// Reconcile the original paid traces independently. No dependencies or provider calls.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual as equal } from "node:util";

const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
const study = JSON.parse(read("../pilot/study.json"));
const { runs } = study;
assert.deepEqual(JSON.parse(read("replay.html").match(/id="data">(.+?)<\/script>/s)[1]), {
  study,
  summary: JSON.parse(read("../pilot/summary.json")),
});
const sum = (xs, fn) => xs.reduce((a, x) => a + fn(x), 0);
const median = (xs) => {
  const a = xs.toSorted((x, y) => x - y);
  return (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2;
};
const calls = new Set();
const actions = (t) => t.actions.map(({ name, args }) => ({ name, args }));
function inspect(run) {
  const steps = run.trace;
  const path = steps.map(actions);
  for (const [index, t] of steps.entries()) {
    const emitted = t.assistant.tool_calls.map((call) => {
      assert.ok(call.call_id && !calls.has(call.call_id));
      calls.add(call.call_id);
      return { name: call.name.replaceAll("__", "."), args: JSON.parse(call.arguments) };
    });
    assert.deepEqual(emitted, path[index]);
    if (!emitted.length) {
      assert.equal(index, steps.length - 1);
      assert.deepEqual(JSON.parse(t.assistant.content), run.answer);
    }
  }
  const tools = path.flat();
  const batches = path.filter((group) => group.length);
  const requestMs = sum(steps, (t) => t.elapsedMs);
  assert.ok(requestMs <= run.elapsedMs);
  const costNano = sum(steps, (t) => {
    const { input, read, write, output } = t.request.receipt;
    return 100 * input - 90 * read + 25 * write + 500 * output;
  });
  return {
    path,
    requests: steps.length,
    batches: batches.length,
    singles: batches.filter((b) => b.length === 1).length,
    finals: steps.length - batches.length,
    mcp: tools.length,
    repeats: tools.filter((t, i) => tools.slice(0, i).some((prev) => equal(t, prev))).length,
    bounded: tools.filter((t) => t.name === "slack.get_channel_history" && (t.args.oldest || t.args.latest))
      .length,
    ms: run.elapsedMs,
    requestMs,
    correct: Number(run.match),
    costNano,
    stop: run.error ?? "",
  };
}
const pairs = [];
for (let i = 0; i < runs.length; i += 2) {
  const a = runs[i],
    b = runs[i + 1];
  assert.equal(a.pair, b.pair);
  assert.equal(a.id, b.id);
  assert.equal(a.trace[0].request.digest, b.trace[0].request.digest);
  const { off, on } = { [a.arm]: inspect(a), [b.arm]: inspect(b) };
  pairs.push({
    pair: a.pair,
    round: a.round,
    task: a.id,
    first: a.arm,
    off,
    on,
    sameFirst: equal(off.path[0], on.path[0]),
    samePath: equal(off.path, on.path),
    delta: on.requests - off.requests,
    deltaMs: on.ms - off.ms,
    affected: Boolean(off.bounded || on.bounded),
  });
}
assert.equal(calls.size, 489);
assert.equal(pairs.length, 24);
assert.deepEqual(
  pairs.filter((p) => p.affected).map((p) => p.pair),
  [6, 9, 16, 19, 21],
);
assert.deepEqual(pairs[3].on.path.flat().slice(0, 7), pairs[3].off.path.flat());
assert.equal(pairs[3].on.repeats, 4);
const fixed = (x) => Number(x.toFixed(3));
function stats(group) {
  const arm = (key) => {
    const data = group.map((p) => p[key]);
    const total = (field) => sum(data, (x) => x[field]);
    return {
      n: data.length,
      correct: total("correct"),
      requests: total("requests"),
      batches: total("batches"),
      singles: total("singles"),
      finals: total("finals"),
      mcp: total("mcp"),
      repeats: total("repeats"),
      bounded: total("bounded"),
      medianMs: fixed(median(data.map((d) => d.ms))),
      totalMs: fixed(total("ms")),
      requestMs: fixed(total("requestMs")),
      meanRequestMs: fixed(total("requestMs") / total("requests")),
      usd: total("costNano") / 1e9,
    };
  };
  const off = arm("off"),
    on = arm("on");
  return {
    off,
    on,
    savingsPct: fixed(100 * (1 - on.usd / off.usd)),
    medianDeltaMs: fixed(median(group.map((p) => p.deltaMs))),
    onFaster: group.filter((p) => p.deltaMs < 0).length,
  };
}
const rows = pairs.map((p) => {
  const { off, on, ...fields } = p;
  const row = { ...fields, deltaMs: fixed(p.deltaMs) };
  for (const [key, arm] of Object.entries({ off, on })) {
    const { path, ...metrics } = arm;
    row[`${key}_sequence`] = path.map((g) => g.length || "F").join(">");
    for (const [k, value] of Object.entries(metrics))
      row[`${key}_${k}`] = typeof value === "number" ? fixed(value) : value;
  }
  return row;
});
const csv = [Object.keys(rows[0]), ...rows.map(Object.values)].map((row) => row.join(",")).join("\n");
if (process.argv.includes("--csv")) console.log(csv);
else {
  assert.equal(csv, read("pairs.csv").trimEnd());
  const groups = {
    all: pairs,
    unaffected: pairs.filter((p) => !p.affected),
    nonIncident: pairs.filter((p) => p.task !== "incident-root-cause"),
    early: pairs.slice(0, 12),
    late: pairs.slice(12),
    more: pairs.filter((p) => p.delta > 0),
    same: pairs.filter((p) => p.delta === 0),
    fewer: pairs.filter((p) => p.delta < 0),
    samePath: pairs.filter((p) => p.samePath),
    sameFirst: pairs.filter((p) => p.sameFirst),
  };
  const { off, on } = stats(pairs);
  assert.deepEqual(
    [off.requests, on.requests, off.batches, on.batches, off.finals, on.finals],
    [84, 104, 60, 81, 24, 23],
  );
  assert.deepEqual([off.mcp, on.mcp, off.singles, on.singles], [246, 243, 18, 44]);
  const clean = stats(groups.unaffected);
  assert.equal(clean.off.mcp, clean.on.mcp);
  assert.deepEqual(
    [clean.off.requests, clean.on.requests, clean.off.correct, clean.on.correct],
    [66, 82, 7, 8],
  );
  if (process.argv.includes("--check")) console.log("Verified 24 pairs, 188 replies and 489 MCP calls.");
  else {
    console.table({ off, on });
    const rows = {};
    for (const task of new Set(pairs.map((p) => p.task))) groups[task] = pairs.filter((p) => p.task === task);
    for (const [name, group] of Object.entries(groups)) {
      const { off, on, savingsPct, medianDeltaMs, onFaster } = stats(group);
      const both = (field) => `${off[field]} / ${on[field]}`;
      rows[name] = {
        pairs: group.length,
        requests: both("requests"),
        MCP: both("mcp"),
        correct: both("correct"),
        medianMs: both("medianMs"),
        medianDeltaMs,
        onFaster,
        savingsPct,
      };
    }
    console.log("Paired columns show Off / On. Deltas use On minus Off.");
    console.table(rows);
  }
}
