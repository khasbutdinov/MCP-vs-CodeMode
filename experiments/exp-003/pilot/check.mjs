// Recompute the recorded pilot offline with Node.js 22+. No provider or SDK is loaded.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
const study = JSON.parse(read("study.json"));
const summary = JSON.parse(read("summary.json"));
const { plan, runs } = study;
const replay = JSON.parse(read("replay.html").match(/id="data">(.+?)<\/script>/s)[1]);
assert.deepEqual(replay, { study, summary });
assert.equal(study.kind, "live");
assert.equal(study.revision, "7faf0e93735c6b11c95a91bea0f0a4585a72ec5d");
assert.equal(study.budgetUsd, 2);
assert.equal(plan.model, "gpt-5.4-mini-2026-03-17");
assert.deepEqual(plan.sizes, [12, 16, 24, 32, 64, 96]);
assert.equal(plan.topK, 6);
assert.equal(plan.topics.length, 4);
assert.equal(runs.length, 48);
const actions = (r) => r.trace.flatMap((s) => s.actions);
const searches = (r) => actions(r).filter((a) => a.name === "discover_tools");
const sum = (rows, fn) => rows.reduce((n, r) => n + fn(r), 0);
const median = (values) => {
  const sorted = values.toSorted((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
};
const csv = read("runs.csv").trimEnd().split(/\r?\n/).slice(1);
assert.equal(csv.length, runs.length);
const modes = ["static", "dynamic"];
const prices = { input: 750, cached: 75, output: 4500 }; // nanodollars per token
const full = (r) => r.usage.input * prices.input + r.usage.output * prices.output;
const cost = (r) => full(r) - r.usage.cached * (prices.input - prices.cached);
const tokens = (r) => r.usage.input + r.usage.output;
let reserved = 0;
const pairs = [];
for (const [i, r] of runs.entries()) {
  if (i % 2 === 0) {
    assert.ok(reserved + 294_000_000 <= study.budgetUsd * 1e9);
    const next = runs[i + 1];
    assert.ok(r.size === next.size && r.id === next.id && r.mode !== next.mode);
    pairs.push(r.mode === "static" ? [r, next] : [next, r]);
  }
  assert.ok(modes.includes(r.mode) && r.usage && r.proxy === null);
  assert.ok(Number.isFinite(r.elapsedMs) && r.elapsedMs > 0);
  assert.ok(!i || Date.parse(r.startedAt) >= Date.parse(runs[i - 1].startedAt));
  assert.ok(r.trace.length > 0 && r.trace.length <= plan.limits.turns);
  assert.ok(actions(r).length <= plan.limits.toolCalls);
  assert.ok(!r.error || !r.match);
  const visible = new Set();
  for (const [j, step] of r.trace.entries()) {
    const last = j + 1 === r.trace.length;
    assert.ok(step.usage && step.usage.input > 0 && step.usage.output >= 0);
    assert.ok((step.usage.cached ?? 0) >= 0 && (step.usage.cached ?? 0) <= step.usage.input);
    assert.ok(step.usage.output <= plan.limits.perResponse);
    assert.ok(
      step.schemas === (r.mode === "static" ? r.size : visible.size + 1) ||
        (last && step.schemas === 0 && !step.actions.length),
    );
    const additions = [];
    for (const a of step.actions) {
      if (a.name === "discover_tools") {
        assert.equal(r.mode, "dynamic");
        assert.ok(a.error || a.matches.length <= plan.topK);
        additions.push(...(a.matches ?? []));
      } else if (r.mode === "dynamic") {
        assert.ok(visible.has(a.name), "Data call before discovery");
      }
    }
    for (const name of additions) visible.add(name);
  }
  for (const key of ["input", "cached", "output"]) {
    assert.equal(
      r.usage[key],
      sum(r.trace, (s) => s.usage[key] ?? 0),
    );
  }
  const list = searches(r);
  assert.equal(
    csv[i],
    [
      "live",
      r.startedAt,
      r.size,
      r.id,
      r.mode,
      r.match,
      r.trace.length,
      list.length,
      actions(r).length - list.length,
      r.usage.input,
      r.usage.output,
      r.elapsedMs,
      r.error,
      r.differences?.join("|"),
    ].join(","),
  );
  reserved += full(r);
}
assert.ok(reserved <= study.budgetUsd * 1e9);
assert.ok(Math.abs(reserved / 1e9 - summary.uncachedUsd) < 1e-9);
for (const { id } of plan.topics) {
  const group = pairs.filter(([a]) => a.id === id);
  assert.deepEqual(
    group.map(([a]) => a.size).sort((a, b) => a - b),
    plan.sizes,
  );
  assert.equal(group.filter(([a, b]) => a.startedAt < b.startedAt).length, 3);
}
function totals(rows) {
  const input = sum(rows, (r) => r.usage.input);
  const output = sum(rows, (r) => r.usage.output);
  return {
    matches: rows.filter((r) => r.match).length,
    n: rows.length,
    input,
    output,
    tokens: input + output,
    ms: median(rows.map((r) => r.elapsedMs)),
    rounds: sum(rows, (r) => r.trace.length),
    searches: sum(rows, (r) => searches(r).length),
  };
}
const checks = [];
for (const [i, size] of plan.sizes.entries()) {
  const rows = runs.filter((r) => r.size === size);
  assert.equal(rows.filter((r, j) => j % 2 === 0 && r.mode === "static").length, 2);
  const [a, b] = modes.map((mode) => totals(rows.filter((r) => r.mode === mode)));
  const row = {
    size,
    static: a,
    dynamic: b,
    quality: b.matches >= a.matches,
    lowerTokens: b.tokens < a.tokens,
    faster: b.ms < a.ms,
  };
  assert.deepEqual(row, summary.grid[i]);
  checks.push(row);
}
for (const key of ["tokens", "time", "both"]) {
  let threshold = null;
  for (const r of checks.toReversed()) {
    if (!r.quality || (key !== "time" && !r.lowerTokens) || (key !== "tokens" && !r.faster)) break;
    threshold = r.size;
  }
  assert.equal(summary.thresholds[key], threshold);
}

const report = {};
for (const mode of modes) {
  const rows = runs.filter((r) => r.mode === mode);
  const errors = rows.filter((r) => r.error).length;
  report[mode] = {
    ...totals(rows),
    cached: sum(rows, (r) => r.usage.cached),
    mcp: sum(rows, (r) => actions(r).length - searches(r).length),
    actionErrors: sum(rows, (r) => actions(r).filter((a) => a.error).length),
    terminalErrors: errors,
    providerMs: sum(rows, (r) => sum(r.trace, (s) => s.elapsedMs)),
    elapsedMs: sum(rows, (r) => r.elapsedMs),
    uncachedUsd: sum(rows, full) / 1e9,
    estimatedUsd: sum(rows, cost) / 1e9,
  };
}
const count = (fn) => pairs.filter(([a, b]) => fn(a, b)).length;
console.log(
  JSON.stringify(
    {
      byArm: report,
      paired: {
        both: count((a, b) => a.match && b.match),
        staticOnly: count((a, b) => a.match && !b.match),
        dynamicOnly: count((a, b) => !a.match && b.match),
        neither: count((a, b) => !a.match && !b.match),
        dynamicFewerTokens: count((a, b) => tokens(b) < tokens(a)),
        dynamicFaster: count((a, b) => b.elapsedMs < a.elapsedMs),
        dynamicLowerCost: count((a, b) => cost(b) < cost(a)),
      },
      thresholds: summary.thresholds,
      uncachedUsd: reserved / 1e9,
      estimatedUsd: sum(runs, cost) / 1e9,
    },
    null,
    2,
  ),
);
