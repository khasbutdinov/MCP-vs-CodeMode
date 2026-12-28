// Independent accounting for the frozen pilot. Node.js only. No network access.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const load = (name) => JSON.parse(read(name));
const data = load("study.json"),
  summary = load("summary.json"),
  answers = load("answers.json");
const { runs, plan } = data;
const rows = read("runs.csv").trimEnd().split("\n").slice(1);
const steps = read("turns.csv").trimEnd().split("\n").slice(1);
assert.deepEqual(JSON.parse(read("replay.html").match(/id="data">(.+?)<\/script>/s)[1]), {
  study: data,
  summary,
});
assert.equal(data.revision, "bcfb3cbda2d39e9048486491d0939435d02224a0");
assert.equal(data.kind, "live");
assert.equal(data.capNano, 1e9);
assert.equal(plan.model, "gpt-6-luna");
assert.deepEqual(plan.options, {
  off: { mode: "explicit", ttl: "30m" },
  on: { mode: "implicit", ttl: "30m" },
});
assert.deepEqual(plan.rates, { ordinary: 100, read: 10, write: 125, output: 500 });
assert.equal(runs.length, 48);
assert.equal(answers.length, 48);
assert.equal(rows.length, 48);
const sum = (xs, f) => xs.reduce((s, r) => s + f(r), 0);
const median = (xs) => {
  const ns = xs.toSorted((a, b) => a - b);
  return (ns[Math.floor((ns.length - 1) / 2)] + ns[Math.floor(ns.length / 2)]) / 2;
};
const ns = (u) => 100 * u.input - 90 * u.read + 25 * u.write + 500 * u.output;
const amount = (r) => sum(r.trace, (t) => ns(t.request.receipt));
const pairs = [];
let guard = 0,
  idx = 0;
for (const [i, r] of runs.entries()) {
  if (i % 2 === 0) {
    assert.ok(guard + 41000000 <= data.capNano);
    const b = runs[i + 1];
    assert.ok(r.id === b.id && r.arm !== b.arm);
    assert.equal(r.trace[0].request.digest, b.trace[0].request.digest);
    assert.equal(r.trace[0].request.receipt.input, b.trace[0].request.receipt.input);
    pairs.push(r.arm === "off" ? [r, b] : [b, r]);
  }
  assert.equal(r.pair, Math.floor(i / 2) + 1);
  assert.equal(r.round, Math.floor(i / 8) + 1);
  assert.ok(r.trace.length <= 20 && r.size === 32 && r.elapsedMs > 0);
  assert.ok(r.trace.flatMap((t) => t.actions).length <= 64);
  const u = r.trace.map((t) => t.request.receipt);
  assert.ok(sum(u, (t) => t.input) <= 100000 && sum(u, (t) => t.output) <= 16000);
  for (const [j, t] of r.trace.entries()) {
    const b = t.request.receipt;
    assert.ok(t.assistant && b);
    assert.equal(t.request.model, summary.comparison.model);
    assert.equal(t.request.mode, plan.options[r.arm].mode);
    for (const n of [b.input, b.output, b.read, b.write]) assert.ok(Number.isSafeInteger(n) && n >= 0);
    assert.ok(b.read + b.write <= b.input && b.output <= 4800);
    if (r.arm === "off") assert.equal(b.read + b.write, 0);
    guard += 125 * b.input + 500 * b.output;
    const cells = steps[idx++].split(",");
    assert.deepEqual(
      cells.slice(5, 12),
      [j + 1, t.request.mode, b.input, b.read, b.write, b.output, ns(b) / 1e9].map(String),
    );
  }
  assert.equal(answers[i].arm, r.arm);
  assert.deepEqual(answers[i].lastMessage, r.trace.at(-1).assistant);
  assert.deepEqual(answers[i].evaluation, r.evaluation);
  assert.deepEqual(answers[i].answer, r.answer);
  if (r.answer) assert.deepEqual(JSON.parse(answers[i].lastMessage.content), r.answer);
  else assert.ok(r.error && !r.match);
  assert.equal(Number(r.match), r.evaluation.metrics.finalAnswer);
  const fields = rows[i].split(",");
  assert.equal(+fields[14], amount(r) / 1e9);
  assert.deepEqual(fields.slice(1, 7), [r.pair, r.round, r.id, r.arm, i % 2 === 0, r.match].map(String));
  assert.deepEqual(
    fields.slice(10, 14).map(Number),
    ["input", "read", "write", "output"].map((k) => sum(u, (t) => t[k])),
  );
  assert.deepEqual(fields.slice(16, 20).map(Number), Object.values(r.evaluation.metrics));
}
assert.equal(idx, steps.length);
assert.ok(guard <= data.capNano);
assert.equal(guard / 1e9, summary.comparison.guardUsd);
const both = pairs.filter(([a, b]) => a.match && b.match);
const describe = (rs) => {
  const turns = rs.flatMap((r) => r.trace);
  const u = turns.map((t) => t.request.receipt);
  return {
    n: rs.length,
    correct: rs.filter((r) => r.match).length,
    requests: turns.length,
    read: sum(u, (t) => t.read),
    write: sum(u, (t) => t.write),
    input: sum(u, (t) => t.input),
    output: sum(u, (t) => t.output),
    costNano: sum(u, ns),
    estimatedUsd: sum(u, ns) / 1e9,
    medianMs: median(rs.map((r) => r.elapsedMs)),
    hits: u.filter((t) => t.read > 0).length,
  };
};
for (const arm of ["off", "on"]) {
  const x = describe(runs.filter((r) => r.arm === arm)),
    y = summary[arm];
  assert.equal(x.correct, y.correct);
  for (const k of ["requests", "read", "write", "input", "output", "costNano", "medianMs", "estimatedUsd"])
    assert.equal(x[k], y.observed[k]);
  assert.equal(x.hits, y.observed.hitRequests);
  for (const { id } of plan.topics) {
    const group = runs.filter((r) => r.id === id && r.arm === arm);
    assert.equal(group.length, 6);
    assert.equal(group.filter((r) => runs.indexOf(r) % 2 === 0).length, 3);
  }
}
const delta = ([a, b]) => b.elapsedMs - a.elapsedMs;
const subset = (ps) => {
  const [off, on] = [0, 1].map((i) => describe(ps.map((p) => p[i])));
  return {
    pairs: ps.length,
    offCorrect: off.correct,
    onCorrect: on.correct,
    offUsd: off.estimatedUsd,
    onUsd: on.estimatedUsd,
    savings: 1 - on.costNano / off.costNano,
    cheaper: ps.filter(([a, b]) => amount(a) > amount(b)).length,
    faster: ps.filter((p) => delta(p) < 0).length,
  };
};
const costDelta = sum(pairs, ([a, b]) => amount(a) - amount(b));
const cache = sum(pairs, ([, b]) =>
  sum(b.trace, (t) => 90 * t.request.receipt.read - 25 * t.request.receipt.write),
);
assert.equal(cache / 1e9, summary.comparison.onCacheEffectUsd);
assert.equal(costDelta / 1e9, summary.comparison.savedUsd);
assert.equal(median(pairs.map(delta)), summary.comparison.pairedMedianDeltaMs);
assert.equal(both.length, summary.comparison.bothCorrect);
assert.equal(pairs.filter(([a, b]) => amount(a) > amount(b)).length, summary.comparison.cheaper);
assert.equal(pairs.filter((p) => delta(p) < 0).length, summary.comparison.faster);
console.log(
  JSON.stringify(
    {
      verifiedPairs: pairs.length,
      requests: idx,
      off: describe(pairs.map((p) => p[0])),
      on: describe(pairs.map((p) => p[1])),
      bothCorrect: both.length ? [0, 1].map((i) => describe(both.map((p) => p[i]))) : [],
      comparison: summary.comparison,
      subsets: {
        bothCorrect: subset(both),
        bothFinished: subset(pairs.filter(([a, b]) => a.answer && b.answer)),
        firstRound: subset(pairs.filter(([a]) => a.round === 1)),
        laterRounds: subset(pairs.filter(([a]) => a.round > 1)),
      },
    },
    null,
    2,
  ),
);
