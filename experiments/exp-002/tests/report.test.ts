import test from "node:test";
import { readFileSync } from "node:fs";
import { liveReport } from "../src/live-report";
import assert from "node:assert/strict";
import { model, SCENARIOS } from "../src/contract";
import { checkSchedule, paired, report, schedule, uniqueTime } from "../src/report";
import type { Measurement, Pair } from "../src/run";

test("hard pilots keep the same tasks and isolate the 40-call budget", () => {
  const read = (dir: string, file: string) => JSON.parse(readFileSync(`hard/${dir}/${file}.json`, "utf8"));
  const initial = read("pilot", "pairs");
  const rerun = read("rerun", "pairs");
  const extended = read("turns-40", "pairs");
  assert.deepEqual(initial.slots, rerun.slots);
  assert.deepEqual(initial.limits, rerun.limits);
  assert.deepEqual(extended.slots, rerun.slots);
  assert.deepEqual(extended.limits, { ...rerun.limits, turns: 40 });
  assert.equal(extended.cap, 2);
  const stamps = new Set<string>();
  let cost = 0;
  for (const dir of ["pilot", "rerun", "turns-40"]) {
    const log = read(dir, "pairs");
    assert.equal(log.model, model);
    assert.equal(log.provider, "openai");
    assert.equal(log.phase, "hard");
    const pairs: Pair[] = log.pairs;
    checkSchedule(pairs, "hard");
    const summary = report(pairs);
    assert.deepEqual(summary, read(dir, "report"));
    const batchCost = (summary.directMcp.listUsd ?? Infinity) + (summary.a2aMcp.listUsd ?? Infinity);
    if (dir === "turns-40") assert.ok(batchCost <= extended.cap);
    else cost += batchCost;
    assert.doesNotMatch(
      JSON.stringify(pairs),
      /demoFacts|demoAnswer|recordId|OPENAI_API_KEY|"messages"|"arguments"|"task"/,
    );
    for (const pair of pairs) {
      assert.ok(!stamps.has(pair.capturedAt));
      stamps.add(pair.capturedAt);
      for (const m of Object.values(pair.measurements)) {
        assert.equal(m.mcpCalls, m.trace.filter((s) => s.wire?.method === "tools/call").length);
        assert.equal(m.a2aCalls, m.trace.filter((s) => s.wire?.method === "SendMessage").length);
        assert.equal(
          m.trace.filter((s) => s.kind === "model" && s.name === "answer").length,
          m.error ? 0 : 1,
        );
        assert.ok(m.modelCalls <= log.limits.turns && m.mcpCalls + m.a2aCalls <= log.limits.toolCalls);
        if (dir === "rerun") {
          assert.equal(m.error, null);
          assert.deepEqual(m.missingSystems, []);
          assert.ok(
            m.trace.filter((s) => s.kind === "model").every((s) => s.maxOutput === log.limits.perResponse),
          );
        }
      }
    }
  }
  assert.ok(cost < 2);
});

test("recorded pilot totals reconcile with every request and all three attempt logs stay separate", () => {
  const read = (name: string) => JSON.parse(readFileSync(`pilot/${name}.json`, "utf8"));
  const stamps = new Set<string>();
  for (const file of ["v1", "v2", "pairs"]) {
    const log = read(file);
    assert.equal(log.model, model);
    assert.equal(log.provider, "openai");
    assert.equal(log.phase, "pilot");
    const pairs: Pair[] = log.pairs;
    checkSchedule(pairs, "pilot");
    assert.doesNotMatch(
      JSON.stringify(pairs),
      /demoFacts|demoAnswer|recordId|OPENAI_API_KEY|"messages"|"arguments"|"task"/,
    );
    for (const p of pairs) {
      assert.ok(!stamps.has(p.capturedAt));
      stamps.add(p.capturedAt);
      for (const m of Object.values(p.measurements)) {
        assert.equal(
          m.mcpCalls,
          m.trace.filter((s) => s.kind === "mcp" && s.wire?.method === "tools/call").length,
        );
        assert.equal(
          m.a2aCalls,
          m.trace.filter((s) => s.kind === "a2a" && s.wire?.method === "SendMessage").length,
        );
      }
    }
    if (file === "pairs") assert.deepEqual(report(pairs), read("report"));
  }
});

function attempt(match: boolean, latencyMs: number): Measurement {
  return {
    mode: "live",
    latencyMs,
    match,
    billedInputTokens: 120,
    billedOutputTokens: 20,
    modelCalls: 1,
    mcpCalls: 0,
    a2aCalls: 0,
    coverage: [],
    missingSystems: [],
    error: match ? null : "invalid_json",
    rankOrder: null,
    slackEvidence: null,
    trace: [
      {
        id: 1,
        actor: "direct",
        kind: "model",
        name: "answer",
        startMs: 0,
        durationMs: latencyMs,
        usage: { input: 120, output: 20 },
      },
    ],
  };
}
function example(): Pair[] {
  let last = 0;
  return schedule("main").map((slot, i) => {
    last = uniqueTime(last);
    return {
      ...slot,
      capturedAt: new Date(last).toISOString(),
      measurements: {
        directMcp: attempt(i % 4 < 2, 10 + i),
        a2aMcp: attempt(i % 2 === 0, 5 + i),
      },
    };
  });
}

test("one pilot pair per question and ten balanced main pairs per question", () => {
  assert.equal(schedule("pilot").length, 4);
  const pairs = example();
  for (const { id } of SCENARIOS)
    for (const order of ["AB", "BA"]) {
      assert.equal(pairs.filter((p) => p.scenarioId === id && p.order === order).length, 5);
    }
  assert.equal(new Set(pairs.map((p) => p.capturedAt)).size, 40);
  assert.ok(pairs.every((p) => p.capturedAt.endsWith("Z")));
  const data = paired("main", pairs);
  assert.equal(data.runs.length, 40);
  assert.deepEqual(Object.keys(data.runs[0].measurements.directMcp), [
    "billedInputTokens",
    "billedOutputTokens",
    "latencyMs",
    "match",
  ]);
  assert.doesNotMatch(JSON.stringify(data), /trace|usage|invalid_json|summary|modelCalls/);
  assert.equal(data.runs.filter((p) => !p.measurements.directMcp.match).length, 20);
});

test("failure-inclusive denominators and both/only A/only B/neither", () => {
  const pairs = example();
  const summary = report(pairs);
  const html = liveReport("main", pairs);
  assert.equal(html.match(/<details>/g)?.length, 40);
  assert.match(html, /120 in · 20 out/);
  assert.doesNotMatch(html, /demoAnswer|recordId|system prompt/);
  assert.deepEqual(summary.outcome, { both: 10, onlyA: 10, onlyB: 10, neither: 10 });
  assert.equal(summary.attempts, 80);
  assert.equal(summary.a2aMcp.faster, 40);
  assert.equal(summary.directMcp.medianMs, 29.5);
  assert.equal(summary.directMcp.tokensPerMatch, 280);
  assert.equal(summary.directMcp.failures.invalid_json, 20);
  for (const p of pairs) p.measurements.a2aMcp.match = false;
  assert.equal(report(pairs).a2aMcp.tokensPerMatch, null);
  pairs[0].measurements.directMcp.billedInputTokens = null;
  assert.equal(report(pairs).directMcp.tokensPerMatch, null);
  assert.equal(report(pairs).directMcp.missingUsage, 1);
});

test("pilot, incomplete, duplicated, demo and unresolved captures cannot reach the site", () => {
  assert.throws(() => paired("pilot", example()), /main/);
  assert.throws(() => paired("main", example().slice(1)), /Incomplete/);
  const pairs = example();
  pairs[0].capturedAt = pairs[1].capturedAt;
  assert.throws(() => paired("main", pairs), /timestamp/);
  for (const update of [
    { mode: "demo" },
    { billedInputTokens: null },
    { billedOutputTokens: 0, billedInputTokens: 0 },
    { latencyMs: -1 },
    { billedInputTokens: 123 },
    { match: true, error: "timeout" },
    { error: "model_mismatch" },
    { trace: [] },
  ]) {
    const batch = example();
    Object.assign(batch[0].measurements.a2aMcp, update);
    assert.throws(() => paired("main", batch), /Unresolved/);
  }
});
