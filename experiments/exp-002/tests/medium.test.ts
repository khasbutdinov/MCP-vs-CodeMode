import assert from "node:assert/strict";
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
