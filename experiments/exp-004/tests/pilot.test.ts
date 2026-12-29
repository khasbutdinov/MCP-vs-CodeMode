import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { connect } from "../../exp-003/src/catalog";
import { recordKeys } from "../../exp-003/src/v2/evidence";
import { type Study, summarize } from "../src/study";
import { withHistoryBounds } from "../src/history";

for (const [dir, version, revision, folder] of [
  ["pilot", "v1", "bcfb3cbda2d39e9048486491d0939435d02224a0", "control"],
  ["v2", "v2", "d3ca1a632a0a153b08ca2121dd6fcdaf12879539", "v2/control"],
] as const) {
  const read = (file: string) => JSON.parse(readFileSync(`${dir}/${file}`, "utf8"));
  const data: Study = read("study.json");

  test(`${version} reproduces the scheduled study, scores and every cost category`, () => {
    assert.equal(data.kind, "live");
    assert.equal(data.revision, revision);
    assert.equal(data.plan.version, version);
    assert.deepEqual(summarize(data), read("summary.json"));
    const archivedControl = JSON.parse(readFileSync(`${folder}/study.json`, "utf8")) as Study;
    assert.equal(archivedControl.kind, "control");
    assert.deepEqual(archivedControl.plan, data.plan);
    assert.deepEqual(summarize(archivedControl), JSON.parse(readFileSync(`${folder}/summary.json`, "utf8")));
    const order = (d: Study) => d.runs.map(({ id, round, arm }) => [id, round, arm]);
    assert.deepEqual(order(archivedControl), order(data));
  });

  test(`${version} replays every executed tool call against local MCP, including errors`, async () => {
    const base = await connect(data.plan.catalog, true);
    const gateway = version === "v2" ? withHistoryBounds(base) : base;
    try {
      const signal = AbortSignal.timeout(60000);
      for (const r of data.runs) {
        let total = 0;
        for (const step of r.trace) {
          assert.ok(step.assistant);
          const calls = step.assistant.tool_calls;
          assert.ok(Array.isArray(calls));
          if (!step.actions.length && calls.length) {
            assert.ok(r.error);
            if (r.error === "tool_limit") assert.ok(total + calls.length > data.plan.limits.toolCalls);
            continue;
          }
          assert.equal(step.actions.length, calls.length);
          assert.ok(step.schemas === 32 || (step.schemas === 0 && !calls.length));
          total += step.actions.length;
          for (const [i, a] of step.actions.entries()) {
            assert.ok(a.args && gateway.tools.some((t) => t.name === a.name));
            assert.equal(a.name.replaceAll(".", "__"), calls[i].name);
            assert.deepEqual(a.args, JSON.parse(calls[i].arguments));
            const out = await gateway.call(a.name, a.args, signal);
            assert.equal(out.error, !!a.error);
            if (out.error) assert.equal((out.data as { error: string }).error, a.errorDetail);
            else assert.deepEqual(recordKeys(a.name, out.data), a.records);
          }
        }
        assert.ok(total <= 64);
      }
    } finally {
      await gateway.close();
    }
  });
}
