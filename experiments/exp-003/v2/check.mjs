// Independent, offline arithmetic for the V2 report. No SDK, provider or secrets.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (file) => JSON.parse(readFileSync(new URL(file, import.meta.url), "utf8"));
const { runs, plan, budgetUsd, kind } = read("study.json");
const answers = read("answers.json");
const summary = read("summary.json");
const first = read("../pilot/study.json");
assert.equal(kind, "live");
assert.equal(budgetUsd, 2);
assert.equal(runs.length, 48);
assert.equal(answers.length, runs.length);
assert.deepEqual(plan, { ...first.plan, version: "v2" });
const order = (rows) => rows.map(({ id, mode, size }) => [id, mode, size]);
assert.deepEqual(order(runs), order(first.runs));

const sum = (rows, f) => rows.reduce((n, r) => n + f(r), 0);
const median = (ns) => {
  const v = ns.toSorted((a, b) => a - b);
  return (v[Math.floor((v.length - 1) / 2)] + v[Math.floor(v.length / 2)]) / 2;
};
const actions = (r) => r.trace.flatMap((t) => t.actions);
const searches = (r) => actions(r).filter((t) => t.name === "discover_tools");
const full = (r) => r.usage.input * 750 + r.usage.output * 4500;
const price = (r) => full(r) - r.usage.cached * 675;
const tokens = (r) => r.usage.input + r.usage.output;
const elapsed = (r) => r.elapsedMs;
const scores = ["toolSelection", "dataCompleteness", "calculation", "finalAnswer"];
const pairs = [];
let guard = 0;
for (const [i, r] of runs.entries()) {
  if (i % 2 === 0) {
    assert.ok(guard + 294_000_000 <= budgetUsd * 1e9);
    const next = runs[i + 1];
    assert.ok(r.id === next.id && r.size === next.size && r.mode !== next.mode);
    pairs.push(r.mode === "static" ? [r, next] : [next, r]);
  }
  for (const k of ["input", "cached", "output"])
    assert.equal(
      r.usage[k],
      sum(r.trace, (s) => s.usage[k] ?? 0),
    );
  guard += full(r);
  assert.ok(r.trace.every((s) => s.assistant && s.usage.input > 0 && (s.usage.cached ?? 0) <= s.usage.input));
  assert.deepEqual(answers[i].answer, r.answer);
  assert.deepEqual(answers[i].lastMessage, r.trace.at(-1).assistant);
  if (r.answer) assert.deepEqual(JSON.parse(answers[i].lastMessage.content), r.answer);
  else assert.ok(r.error && !r.match);
  const { metrics, groups, offTask, checks, diagnostics } = r.evaluation;
  const selected = groups.filter((g) => g.selected).length;
  assert.equal(metrics.toolSelection, (2 * selected) / (groups.length + selected + offTask.length));
  assert.equal(metrics.dataCompleteness, sum(groups, (g) => g.found / g.total) / groups.length);
  assert.equal(
    metrics.calculation,
    Object.values(checks).filter(Boolean).length / Object.keys(checks).length,
  );
  assert.equal(metrics.finalAnswer, Number(r.match));
  assert.equal(r.match, r.evaluation.legacy);
  if (diagnostics.arr) {
    const rows = r.answer.accounts;
    const total = rows.length ? sum(rows, (x) => (x.atRisk ? x.arrUsd : 0)) : null;
    assert.equal(total, diagnostics.arr.sumOfReportedRows);
    assert.equal(diagnostics.arr.reported, r.answer.revenueAtRiskUsd);
    assert.equal(diagnostics.arr.expected, 218880);
  }
}
assert.ok(guard <= budgetUsd * 1e9 && Math.abs(guard / 1e9 - summary.uncachedUsd) < 1e-9);
const describe = (rows) => ({
  n: rows.length,
  matches: rows.filter((r) => r.match).length,
  scores: Object.fromEntries(scores.map((k) => [k, sum(rows, (r) => r.evaluation.metrics[k]) / rows.length])),
  answers: rows.filter((r) => r.answer).length,
  complete: rows.filter((r) => r.evaluation.metrics.dataCompleteness === 1).length,
  requests: sum(rows, (r) => r.trace.length),
  searches: sum(rows, (r) => searches(r).length),
  mcp: sum(rows, (r) => actions(r).length - searches(r).length),
  errors: sum(rows, (r) => actions(r).filter((a) => a.error).length),
  tokens: sum(rows, tokens),
  cached: sum(rows, (r) => r.usage.cached),
  ms: median(rows.map(elapsed)),
  estimatedUsd: sum(rows, price) / 1e9,
  uncachedUsd: sum(rows, full) / 1e9,
});
const split = (rows) =>
  Object.fromEntries(["static", "dynamic"].map((m) => [m, describe(rows.filter((r) => r.mode === m))]));
const grid = plan.sizes.map((size) => ({ size, ...split(runs.filter((r) => r.size === size)) }));
for (const [i, cell] of grid.entries()) {
  assert.equal(summary.grid[i].size, cell.size);
  for (const mode of ["static", "dynamic"])
    for (const k of ["matches", "tokens", "ms", "scores", "searches"])
      assert.deepEqual(cell[mode][k], summary.grid[i][mode][k]);
}
const threshold = (f) =>
  grid.find((_, i) => grid.slice(i).every(({ static: a, dynamic: b }) => b.matches >= a.matches && f(a, b)))
    ?.size ?? null;
const thresholds = {
  tokens: threshold((a, b) => b.tokens < a.tokens),
  time: threshold((a, b) => b.ms < a.ms),
  both: threshold((a, b) => b.tokens < a.tokens && b.ms < a.ms),
};
assert.deepEqual(thresholds, summary.thresholds);
const wins = (ps) => ({
  n: ps.length,
  both: ps.filter(([a, b]) => a.match && b.match).length,
  staticOnly: ps.filter(([a, b]) => a.match && !b.match).length,
  dynamicOnly: ps.filter(([a, b]) => b.match && !a.match).length,
  neither: ps.filter(([a, b]) => !a.match && !b.match).length,
  fewerTokens: ps.filter(([a, b]) => tokens(b) < tokens(a)).length,
  faster: ps.filter(([a, b]) => elapsed(b) < elapsed(a)).length,
  cheaper: ps.filter(([a, b]) => price(b) < price(a)).length,
});
const both = pairs.filter(([a, b]) => a.match && b.match);
console.log(
  JSON.stringify(
    {
      thresholds,
      estimatedUsd: sum(runs, price) / 1e9,
      uncachedUsd: guard / 1e9,
      byArm: split(runs),
      paired: wins(pairs),
      bothCorrect: { ...wins(both), ...split(both.flat()) },
      byQuestion: Object.fromEntries(
        plan.topics.map(({ id }) => [id, split(runs.filter((r) => r.id === id))]),
      ),
      grid,
    },
    null,
    2,
  ),
);
