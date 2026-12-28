import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { connect } from "../src/catalog";
import { enoughBudget, plan, summarize, upperCost, type Study } from "../src/study";
import { grade, metricKeys } from "../src/v2/grading";
import { recordKeys } from "../src/v2/evidence";

const read = (file: string) => readFileSync(`v2/${file}`, "utf8");
const data: Study = JSON.parse(read("study.json"));
const final = JSON.parse(read("answers.json"));

test("the archived offline control passed the same grid before the paid capture", () => {
  const control: Study = JSON.parse(read("control/study.json"));
  assert.equal(control.kind, "control");
  assert.equal(control.revision, data.revision);
  assert.deepEqual(control.plan, data.plan);
  assert.deepEqual(summarize(control), JSON.parse(read("control/summary.json")));
  assert.equal(read("control/runs.csv").trim().split(/\r?\n/).length, 49);
  for (const r of control.runs) {
    assert.ok(Date.parse(r.startedAt) <= Date.parse(data.startedAt));
    assert.ok(!r.usage && r.proxy && r.answer && r.match && r.evaluation);
    for (const k of metricKeys) assert.equal(r.evaluation.metrics[k], 1);
    assert.deepEqual(
      grade(
        r.id,
        r.answer,
        r.trace.flatMap((t) => t.actions),
      ),
      r.evaluation,
    );
  }
});

test("V2 archived answers, raw messages, charges, CSV and replay agree", () => {
  assert.equal(data.kind, "live");
  assert.equal(data.revision, "fd597180c10883191d33340180619423fc7e3ae9");
  assert.deepEqual(data.plan, { ...plan, version: "v2" });
  const first: Study = JSON.parse(read("../pilot/study.json"));
  const order = (s: Study) => s.runs.map(({ id, mode, size }) => [id, mode, size]);
  assert.deepEqual(data.plan, { ...first.plan, version: "v2" });
  assert.deepEqual(order(data), order(first));
  assert.equal(data.budgetUsd, 2);
  assert.equal(data.runs.filter((r) => r.answer).length, 44);
  assert.equal(data.runs.flatMap((r) => r.trace).filter((t) => t.assistant).length, 196);
  const summary = summarize(data);
  assert.deepEqual(summary, JSON.parse(read("summary.json")));
  const embedded = read("replay.html").match(/id="data">(.+?)<\/script>/s);
  assert.ok(embedded);
  assert.deepEqual(JSON.parse(embedded[1]), { study: data, summary });
  const rows = read("runs.csv").trim().split(/\r?\n/).slice(1);
  assert.equal(data.runs.length, 48);
  assert.equal(rows.length, 48);
  assert.equal(final.length, 48);
  let usd = 0;
  for (const [index, r] of data.runs.entries()) {
    if (index % 2 === 0) assert.ok(enoughBudget(usd, 2));
    assert.ok(r.evaluation && r.usage && r.trace.length);
    const last = r.trace.at(-1)?.assistant;
    assert.ok(last);
    assert.equal(final[index].pair, Math.floor(index / 2) + 1);
    assert.equal(final[index].id, r.id);
    assert.equal(final[index].size, r.size);
    assert.equal(final[index].mode, r.mode);
    assert.equal(final[index].error, r.error ?? null);
    assert.deepEqual(final[index].metrics, r.evaluation.metrics);
    assert.deepEqual(final[index].diagnostics, r.evaluation.diagnostics);
    assert.deepEqual(final[index].differences, r.differences);
    assert.deepEqual(final[index].lastMessage, last);
    assert.deepEqual(final[index].answer, r.answer);
    if (r.answer) {
      assert.ok(last.content);
      assert.deepEqual(JSON.parse(last.content), r.answer);
    } else assert.ok(r.error && !r.match);
    const actions = r.trace.flatMap((t) => t.actions);
    const evaluation = grade(r.id, r.answer ?? undefined, actions);
    assert.deepEqual(r.evaluation, evaluation);
    assert.equal(evaluation.match, r.match);
    assert.deepEqual(evaluation.differences, r.differences);
    for (const key of ["input", "cached", "output"] as const) {
      assert.equal(
        r.usage[key],
        r.trace.reduce((sum, t) => sum + (t.usage?.[key] ?? 0), 0),
      );
    }
    const csv = rows[index].split(",");
    assert.equal(csv[2], String(r.size));
    assert.equal(csv[5], String(r.match));
    assert.deepEqual(
      csv.slice(14, 18).map(Number),
      metricKeys.map((k) => r.evaluation?.metrics[k]),
    );
    usd += upperCost(r);
  }
  assert.ok(usd <= 2);
  assert.equal(usd, summary.uncachedUsd);
});

test("the two additional incident misses share a single discovery query that missed error telemetry", async () => {
  const missed = data.runs.filter((r) => r.mode === "dynamic" && r.id === "incident-root-cause" && !r.match);
  assert.deepEqual(
    missed.map((r) => r.size).sort((a, b) => a - b),
    [64, 96],
  );
  const queries = new Set<string>();
  for (const r of missed) {
    const gateway = await connect(r.size, true);
    try {
      const searches = r.trace.flatMap((t) => t.actions).filter((a) => a.name === "discover_tools");
      assert.equal(searches.length, 1);
      const [s] = searches;
      assert.ok(s.query && s.matches);
      queries.add(s.query);
      assert.deepEqual(s.matches, gateway.search(s.query));
      assert.ok(!s.matches.some((name) => name.startsWith("telemetry.")));
      assert.deepEqual(r.differences, ["spikeFingerprint"]);
      assert.equal(r.answer?.spikeFingerprint, "webhook-ingest:HMAC verification failed");
      assert.ok(gateway.search("telemetry errors").includes("telemetry.query_errors"));
    } finally {
      await gateway.close();
    }
  }
  assert.equal(queries.size, 1);
});

test("replay V2 tool arguments through local MCP and reproduce the exact evidence, errors and visibility", async () => {
  const batch = new Set(data.runs.map((r) => r.size));
  const signal = AbortSignal.timeout(30000);
  for (const size of batch) {
    const gateway = await connect(size, true);
    try {
      for (const r of data.runs.filter((r) => r.size === size)) {
        const visible = new Set<string>();
        let executed = 0;
        for (const t of r.trace) {
          const calls = t.assistant?.tool_calls;
          assert.ok(t.assistant && t.usage);
          assert.ok(t.schemas === (r.mode === "static" ? size : 1 + visible.size) || !t.schemas);
          if (!Array.isArray(calls)) {
            assert.equal(t.actions.length, 0);
            continue;
          }
          if (!t.actions.length) {
            assert.ok(r.error);
            if (r.error === "tool_limit") assert.ok(executed + calls.length > plan.limits.toolCalls);
            continue;
          }
          assert.equal(t.actions.length, calls.length);
          const add: string[] = [];
          for (const [i, a] of t.actions.entries()) {
            executed++;
            assert.equal(a.name.replace(".", "__"), calls[i].function.name);
            assert.deepEqual(a.args, JSON.parse(calls[i].function.arguments));
            if (a.name === "discover_tools") {
              assert.equal(r.mode, "dynamic");
              if (a.query) {
                const hits = gateway.search(a.query);
                assert.deepEqual(a.matches, hits);
                add.push(...hits);
              } else assert.ok(a.error);
            } else {
              if (r.mode === "dynamic") assert.ok(visible.has(a.name));
              assert.ok(a.args);
              const { data: result, error } = await gateway.call(a.name, a.args, signal);
              assert.equal(error, !!a.error);
              if (error) assert.equal((result as { error: string }).error, a.errorDetail);
              else assert.deepEqual(recordKeys(a.name, result), a.records);
            }
          }
          for (const name of add) visible.add(name);
        }
        assert.ok(executed <= plan.limits.toolCalls);
      }
    } finally {
      await gateway.close();
    }
  }
});
