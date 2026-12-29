import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { authorize, profile } from "../src/capture";
import { methods, limits } from "../src/contract";
import { MEDIUM } from "../src/medium";
import { startNetwork } from "../src/network";
import { checkSchedule, paired, report, schedule } from "../src/report";
import { score, mismatchedFields } from "../src/score";
import { sample } from "../src/site";
import { mediumQueries } from "../src/medium-demo";
import references from "../medium/references.json";
import { model } from "../src/contract";
import { mediumSummary } from "../src/medium-summary";
import type { Pair } from "../src/run";

test("the four medium tasks use matched inputs and a balanced 16-pair schedule", () => {
  const slots = schedule("medium");
  assert.equal(slots.length, 16);
  assert.deepEqual(profile("medium"), { dir: "captures/medium", budget: { ...limits, turns: 40 } });
  assert.throws(
    () =>
      authorize("medium", ["--budget-usd=2.01", "--confirm-paid"], () => {
        throw Error("key lookup");
      }),
    /cap/,
  );
  assert.throws(() => profile("medium", ["--turns=20"]));
  for (const { id } of MEDIUM) {
    const rows = slots.filter((s) => s.scenarioId === id);
    assert.equal(rows.length, 4);
    assert.equal(rows.filter((s) => s.order === "AB").length, 2);
    assert.equal(new Set(rows.map((s) => slots.indexOf(s) % 4)).size, 4);
  }
  for (const i of [0, 2]) {
    assert.deepEqual(mediumQueries(MEDIUM[i].id), mediumQueries(MEDIUM[i + 1].id));
    assert.deepEqual(MEDIUM[i].systems, MEDIUM[i + 1].systems);
  }
});
test("eight scripted HTTP answers match independent references with zero model calls", async (t) => {
  const net = await startNetwork();
  t.after(net.close);
  const { pairs } = await sample(net, "medium");
  assert.equal(pairs.length, 4);
  for (const [i, { measurements, scenarioId }] of pairs.entries()) {
    const task = MEDIUM[i];
    assert.equal(scenarioId, task.id);
    for (const method of methods) {
      const m = measurements[method];
      assert.equal(m.modelCalls, 0);
      assert.equal(m.billedInputTokens, null);
      assert.equal(m.billedOutputTokens, null);
      assert.equal(m.mcpCalls, 4);
      assert.equal(m.a2aCalls, method === "a2aMcp" ? 3 : 0);
      assert.deepEqual(m.missingSystems, []);
      assert.deepEqual(m.demoAnswer, references[task.id]);
      assert.ok(m.trace.filter((s) => s.wire).every((s) => s.wire?.status === 200));
    }
  }
  assert.throws(() => checkSchedule(pairs, "medium"), /unbalanced/);
  assert.throws(() => paired("medium", pairs), /main/);
  assert.throws(() => report(pairs, "hard"), /combine/);
  assert.throws(() => report(pairs, "pilot"), /combine/);
});
test("all medium pairs, timings, usage and costs reconcile with the frozen protocol", () => {
  const read = (name: string) => JSON.parse(readFileSync(`medium/${name}.json`, "utf8"));
  const capture = read("pairs");
  const pairs: Pair[] = capture.pairs;
  assert.equal(capture.model, model);
  assert.equal(capture.provider, "openai");
  assert.equal(capture.cap, 2);
  assert.equal(capture.phase, "medium");
  assert.deepEqual(capture.limits, profile("medium").budget);
  assert.deepEqual(capture.slots, schedule("medium"));
  assert.deepEqual(report(pairs), read("report"));
  const comparison = mediumSummary(pairs);
  assert.deepEqual(comparison, read("comparison"));
  assert.throws(() => mediumSummary(pairs.slice(1)), /unbalanced/);
  assert.throws(() => mediumSummary(pairs.slice().reverse()), /unbalanced/);
  assert.doesNotMatch(
    JSON.stringify(pairs),
    /demoAnswer|demoFacts|recordId|"messages"|"task"|"arguments"|OPENAI_API_KEY/,
  );
  let listUsd = 0;
  for (const method of methods) {
    const rows = pairs.map((p) => p.measurements[method]);
    const spans = rows.flatMap((r) => r.trace).filter((s) => s.kind === "model");
    const totals = comparison.all[method];
    assert.equal(totals.modelCalls, spans.length);
    assert.equal(
      totals.matches,
      comparison.groups.reduce((s, g) => s + g[method].matches, 0),
    );
    const cost = spans.reduce((s, m) => {
      assert.ok(m.usage && m.usage.cached !== undefined);
      const { input, output, cached } = m.usage;
      return s + ((input - cached) * 0.75 + cached * 0.075 + output * 4.5) / 1e6;
    }, 0);
    assert.ok(totals.cacheAdjustedUsd !== null && Math.abs(cost - totals.cacheAdjustedUsd) < 1e-9);
    for (const row of rows) {
      assert.ok(row.modelCalls <= 40 && row.mcpCalls + row.a2aCalls <= 64);
      assert.equal(row.mcpCalls, row.trace.filter((t) => t.wire?.method === "tools/call").length);
      assert.equal(row.a2aCalls, row.trace.filter((t) => t.wire?.method === "SendMessage").length);
      assert.equal(row.match, !row.error && row.mismatchedFields?.length === 0);
    }
    listUsd += totals.listUsd;
  }
  assert.ok(listUsd <= capture.cap);
  for (const group of [comparison.all, ...comparison.groups, ...comparison.tasks]) {
    const { both, onlyA, onlyB, neither } = group.outcome;
    assert.equal(group.pairs, both + onlyA + onlyB + neither);
    assert.equal(group.extraMatches, onlyB - onlyA);
    assert.equal(
      group.incrementalUsdPerExtraMatch,
      onlyB > onlyA ? group.deltaListUsd / (onlyB - onlyA) : null,
    );
  }
});

test("medium scoring rejects missing fields, incorrect joins, duplicates and revenue errors", () => {
  for (const { id } of MEDIUM) {
    const expected = references[id];
    assert.ok(score(id, { ...expected, summary: "Optional" }).match);
    for (const field of Object.keys(expected)) {
      const incomplete: Record<string, unknown> = { ...expected };
      delete incomplete[field];
      assert.equal(score(id, incomplete).match, false);
      assert.deepEqual(mismatchedFields(id, incomplete), [field]);
    }
  }
  const id = "medium-renewal-review";
  const answer = structuredClone(references[id]);
  answer.reviewSlugs.reverse();
  assert.ok(score(id, answer).match);
  assert.ok(!score(id, { ...answer, totalMrrUsd: answer.totalMrrUsd + 1 }).match);
  answer.reviewSlugs.push(answer.reviewSlugs[0]);
  assert.ok(!score(id, answer).match);
  const gap = structuredClone(references["medium-release-gaps"]);
  gap.unacknowledged[0].issue = "LIN-121";
  assert.ok(!score("medium-release-gaps", gap).match);
});
