import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { methods } from "../src/contract";
import { HARD } from "../src/hard";
import { allocate } from "../src/hard-demo";
import { startNetwork } from "../src/network";
import { checkSchedule, paired, report, schedule } from "../src/report";
import { score, mismatchedFields } from "../src/score";
import { sample } from "../src/site";
import references from "../hard/references.json";

test("eight scripted HTTP runs solve four new references and leave billing empty", async (t) => {
  const net = await startNetwork();
  t.after(net.close);
  const { pairs } = await sample(net, "hard");
  assert.deepEqual(
    pairs.map(({ scenarioId, order }) => ({ scenarioId, order })),
    schedule("hard"),
  );
  assert.equal(pairs.length, 4);
  for (const [index, p] of pairs.entries()) {
    const scenario = HARD[index];
    assert.equal(p.scenarioId, scenario.id);
    for (const method of methods) {
      const m = p.measurements[method];
      assert.equal(m.mode, "demo");
      assert.equal(m.modelCalls, 0);
      assert.equal(m.billedInputTokens, null);
      assert.equal(m.billedOutputTokens, null);
      assert.equal(m.mcpCalls, [9, 8, 6, 5][index]);
      assert.equal(m.a2aCalls, method === "a2aMcp" ? scenario.systems.length : 0);
      assert.equal(m.match, true);
      assert.deepEqual(m.missingSystems, []);
      assert.deepEqual(m.demoAnswer, references[scenario.id]);
      for (const s of m.trace.filter((s) => s.wire)) assert.equal(s.wire?.status, 200);
    }
  }
  const original = JSON.parse(readFileSync("pilot/pairs.json", "utf8")).pairs;
  assert.throws(() => report([...pairs, ...original]), /combine/);
  assert.throws(() => checkSchedule(original, "hard"), /unbalanced/);
  assert.throws(() => checkSchedule(pairs, "pilot"), /unbalanced/);
  assert.throws(() => paired("hard", pairs), /main/);
});

test("every structured field matters and error logs contain no model-supplied keys", () => {
  for (const { id } of HARD) {
    const expected = references[id];
    assert.ok(score(id, { ...expected, summary: "Free text" }).match);
    for (const key of Object.keys(expected)) {
      const partial: Record<string, unknown> = { ...expected };
      delete partial[key];
      assert.equal(score(id, partial).match, false);
      assert.deepEqual(mismatchedFields(id, partial), [key]);
    }
    assert.deepEqual(mismatchedFields(id, { ...expected, "private material": 1 }), ["unexpected_fields"]);
  }
  const key = "hard-renewal-coverage";
  const response = structuredClone(references[key]);
  response.zones.reverse();
  assert.ok(score(key, response).match);
  response.zones[0].arrUsd++;
  assert.equal(score(key, response).match, false);
  assert.deepEqual(mismatchedFields(key, response), ["zones"]);
});

test("rescue plans match exhaustive subset search, including ties and replacement", () => {
  const options = [
    { id: "cus_0001", days: 1, arr: 50400 },
    { id: "cus_0002", days: 1, arr: 52560 },
    { id: "cus_0004", days: 3, arr: 56880 },
    { id: "cus_0005", days: 2, arr: 59040 },
    { id: "cus_0009", days: 3, arr: 67680 },
  ];
  const cases = [
    options,
    [
      { id: "c", days: 2, arr: 2 },
      { id: "b", days: 1, arr: 2 },
      { id: "a", days: 1, arr: 2 },
    ],
  ];
  for (const rows of cases) {
    const plans = Array.from({ length: 2 ** rows.length }, (_, mask) => {
      const selected = rows.filter((_, i) => mask & (1 << i));
      return {
        customerIds: selected.map((c) => c.id).sort(),
        daysUsed: selected.reduce((n, c) => n + c.days, 0),
        arrUsd: selected.reduce((n, c) => n + c.arr, 0),
      };
    });
    for (let days = 0; days <= 6; days++) {
      const best = plans
        .filter((p) => p.daysUsed <= days)
        .sort(
          (a, b) =>
            b.arrUsd - a.arrUsd ||
            a.daysUsed - b.daysUsed ||
            a.customerIds.join(",").localeCompare(b.customerIds.join(",")),
        )[0];
      assert.deepEqual(allocate(rows, days), best);
    }
  }
});
