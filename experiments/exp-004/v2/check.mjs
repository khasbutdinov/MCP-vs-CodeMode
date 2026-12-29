// Recompute the final paid study from the recorded responses without network access.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual as equal } from "node:util";

const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
const json = (file) => JSON.parse(read(file));
const data = json("study.json"),
  summary = json("summary.json"),
  control = json("control/study.json");
const { runs, plan } = data;
const pilot = json("../pilot/study.json");
const answers = json("answers.json");
const csv = (name) => read(name).trimEnd().split("\n").slice(1);
const steps = csv("turns.csv"),
  attempts = csv("runs.csv");
const order = (d) => d.runs.map((r) => [r.id, r.round, r.pair, r.arm]);
assert.deepEqual(JSON.parse(read("replay.html").match(/id="data">(.+?)<\/script>/s)[1]), {
  study: data,
  summary,
});
assert.equal(data.kind, "live");
assert.equal(data.revision, "d3ca1a632a0a153b08ca2121dd6fcdaf12879539");
assert.equal(data.capNano, 1e9);
assert.equal(plan.version, "v2");
assert.equal(plan.model, "gpt-6-luna");
assert.deepEqual(plan.rates, { ordinary: 100, write: 125, read: 10, output: 500 });
assert.deepEqual(plan, {
  ...pilot.plan,
  version: "v2",
  fixture: "EXP-003 V2 with normalized Slack history bounds",
});
assert.notEqual(data.cacheKey, pilot.cacheKey);
assert.equal(control.kind, "control");
assert.deepEqual(control.plan, plan);
assert.deepEqual(order(data), order(pilot));
assert.deepEqual(order(data), order(control));
assert.ok(control.runs.every((r) => r.match && r.trace.every((t) => !t.request.receipt)));
for (const rows of [runs, attempts, answers]) assert.equal(rows.length, 48);

const sum = (xs, f) => xs.reduce((a, x) => a + f(x), 0);
const median = (xs) => {
  const sorted = xs.toSorted((a, b) => a - b);
  return (sorted[Math.floor((xs.length - 1) / 2)] + sorted[Math.floor(xs.length / 2)]) / 2;
};
const receipt = (t) => t.request.receipt;
const rate = (t) => {
  const { input, read, write, output } = receipt(t);
  return 100 * input - 90 * read + 25 * write + 500 * output;
};
const cost = (r) => sum(r.trace, rate);
const calls = (r) => r.trace.flatMap((t) => t.actions);
const path = (r) => r.trace.map((t) => t.actions.map(({ name, args }) => [name, args]));
const ids = new Set(),
  pairs = [];
let guard = 0,
  cursor = 0;
for (const [i, r] of runs.entries()) {
  const t = r.trace,
    actions = calls(r);
  const key = ["live", r.pair, r.round, r.id, r.arm];
  if (i % 2 === 0) {
    const partner = runs[i + 1];
    assert.ok(guard + 41000000 <= data.capNano);
    assert.ok(t[0].request.digest);
    assert.equal(t[0].request.digest, partner.trace[0].request.digest);
    assert.equal(receipt(t[0]).input, receipt(partner.trace[0]).input);
    pairs.push(r.arm === "off" ? [r, partner] : [partner, r]);
  }
  const usage = ["input", "read", "write", "output"].map((k) => sum(t, (s) => receipt(s)[k]));
  assert.ok(t.length <= 20 && actions.length <= 64 && usage[0] <= 100000 && usage[3] <= 16000);
  assert.ok(r.elapsedMs >= sum(t, (s) => s.elapsedMs));
  assert.equal(Number(r.match), r.evaluation.metrics.finalAnswer);
  const answer = answers[i];
  assert.deepEqual(answer.lastMessage, t.at(-1).assistant);
  assert.deepEqual(answer.answer, r.answer);
  assert.deepEqual(answer.evaluation, r.evaluation);
  if (r.answer) assert.deepEqual(JSON.parse(t.at(-1).assistant.content), r.answer);
  else assert.ok(r.error && !r.match);
  for (const [j, s] of t.entries()) {
    const req = s.request,
      u = receipt(s);
    assert.equal(req.model, summary.comparison.model);
    assert.equal(req.mode, plan.options[r.arm].mode);
    for (const k of ["input", "read", "write", "output"]) assert.ok(Number.isSafeInteger(u[k]) && u[k] >= 0);
    assert.ok(u.input && u.read + u.write <= u.input && u.output <= 4800);
    if (r.arm === "off") assert.equal(u.read + u.write, 0);
    guard += 125 * u.input + 500 * u.output;
    const emitted = s.assistant.tool_calls;
    for (const call of emitted) {
      assert.ok(call.call_id && !ids.has(call.call_id));
      ids.add(call.call_id);
    }
    assert.deepEqual(
      emitted.map((c) => [c.name.replaceAll("__", "."), JSON.parse(c.arguments)]),
      path(r)[j],
    );
    assert.equal(
      steps[cursor++],
      [
        ...key,
        j + 1,
        req.mode,
        u.input,
        u.read,
        u.write,
        u.output,
        rate(s) / 1e9,
        s.elapsedMs,
        s.actions.length,
        req.status,
        req.digest,
      ].join(","),
    );
  }
  assert.equal(
    attempts[i],
    [
      ...key,
      i % 2 === 0,
      r.match,
      r.elapsedMs,
      t.length,
      actions.length,
      ...usage,
      cost(r) / 1e9,
      (usage[0] * 100 + usage[3] * 500) / 1e9,
      ...Object.values(r.evaluation.metrics),
      r.error,
      r.differences.join("|"),
    ].join(","),
  );
}
assert.equal(cursor, steps.length);
assert.ok(guard <= data.capNano);
assert.equal(guard / 1e9, summary.comparison.guardUsd);
const paired = (group, time) => {
  const diff = group.map(([a, b]) => time(b) - time(a));
  return { pairs: group.length, medianDeltaMs: median(diff), onFaster: diff.filter((v) => v < 0).length };
};
const stats = (rows) => {
  const ts = rows.flatMap((r) => r.trace);
  const batches = ts.filter((t) => t.actions.length);
  const actions = rows.flatMap(calls);
  const bounds = actions.filter(
    (a) => a.name === "slack.get_channel_history" && (a.args.oldest || a.args.latest),
  );
  return {
    correct: rows.filter((r) => r.match).length,
    requests: ts.length,
    batches: batches.length,
    finals: rows.filter((r) => r.answer).length,
    singles: batches.filter((t) => t.actions.length === 1).length,
    mcp: actions.length,
    toolErrors: actions.filter((a) => a.error).length,
    bounded: bounds.map((a) => a.records?.length),
    medianMs: median(rows.map((r) => r.elapsedMs)),
    avgRequestMs: sum(ts, (t) => t.elapsedMs) / ts.length,
    requestMs: sum(ts, (t) => t.elapsedMs),
    taskMs: sum(rows, (r) => r.elapsedMs),
    costNano: sum(rows, cost),
    input: sum(ts, (t) => receipt(t).input),
    output: sum(ts, (t) => receipt(t).output),
    read: sum(ts, (t) => receipt(t).read),
    write: sum(ts, (t) => receipt(t).write),
    hitRequests: ts.filter((t) => receipt(t).read).length,
  };
};
const off = stats(pairs.map((p) => p[0])),
  on = stats(pairs.map((p) => p[1]));
for (const [name, calc] of Object.entries({ off, on })) {
  const expected = summary[name];
  assert.deepEqual(
    [calc.correct, calc.mcp, calc.toolErrors, calc.finals],
    [expected.correct, expected.toolCalls, expected.toolErrors, expected.answers],
  );
  for (const k of ["requests", "input", "output", "read", "write", "hitRequests", "costNano", "medianMs"])
    assert.equal(calc[k], expected.observed[k]);
  assert.equal(calc.batches + calc.finals, calc.requests);
}
const elapsed = (r) => r.elapsedMs,
  timing = paired(pairs, elapsed);
const c = summary.comparison;
assert.equal((off.costNano + on.costNano) / 1e9, c.totalUsd);
assert.equal((off.costNano - on.costNano) / 1e9, c.savedUsd);
assert.equal((90 * on.read - 25 * on.write) / 1e9, c.onCacheEffectUsd);
assert.equal(timing.medianDeltaMs, c.pairedMedianDeltaMs);
assert.equal(timing.onFaster, c.faster);
assert.equal(pairs.filter(([a, b]) => a.match && b.match).length, c.bothCorrect);
assert.equal(pairs.filter(([a, b]) => cost(a) > cost(b)).length, c.cheaper);
assert.equal(
  c.verdict === "lower_cost_at_equal_or_higher_accuracy",
  on.read > 0 && on.costNano < off.costNano && on.correct >= off.correct && on.correct > 0,
);

const opening = (ps) => ({
  ...paired(ps, (r) => r.trace[0].elapsedMs),
  hits: ps.filter(([, r]) => receipt(r.trace[0]).read > 0).length,
  medianMs: [0, 1].map((i) => median(ps.map((p) => p[i].trace[0].elapsedMs))),
  output: [0, 1].map((i) => sum(ps, (p) => receipt(p[i].trace[0]).output)),
});
const subset = (ps) =>
  ps.length
    ? { ...paired(ps, elapsed), off: stats(ps.map((p) => p[0])), on: stats(ps.map((p) => p[1])) }
    : null;
const diagnostics = {
  off,
  on,
  comparison: c,
  verifiedCalls: ids.size,
  firstRound: opening(pairs.slice(0, 4)),
  laterRounds: opening(pairs.slice(4)),
  sameFirst: pairs.filter(([a, b]) => equal(path(a)[0], path(b)[0])).length,
  samePath: pairs.filter(([a, b]) => equal(path(a), path(b))).length,
  moreSameFewer: [1, 0, -1].map(
    (sign) => pairs.filter(([a, b]) => Math.sign(b.trace.length - a.trace.length) === sign).length,
  ),
  bothCorrect: subset(pairs.filter(([a, b]) => a.match && b.match)),
  completed: subset(pairs.filter(([a, b]) => a.answer && b.answer)),
  byRound: [1, 2, 3, 4, 5, 6].map((round) => subset(pairs.filter(([a]) => a.round === round))),
  byTask: plan.topics.map(({ id }) => subset(pairs.filter(([a]) => a.id === id))),
};
if (process.argv.includes("--check")) {
  assert.deepEqual(json("diagnostics.json"), diagnostics);
  console.log(`Verified v2 · ${pairs.length} pairs, ${steps.length} requests and ${ids.size} MCP calls.`);
} else console.log(JSON.stringify(diagnostics, null, 2));
