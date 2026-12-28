import assert from "node:assert/strict";
import { test } from "node:test";
import { DATASET } from "../../exp-001/src/lib/data/dataset";
import { getGroundTruth } from "../../exp-001/src/lib/scenarios/ground-truth";
import { model, type Obj } from "../../exp-002/src/contract";
import { connect, sizes } from "../src/catalog";
import { control, run } from "../src/run";
import { summarize, sweep } from "../src/study";
import { fixture, refund, health, incident, pr, guidance, readV2 } from "../src/v2/fixtures";
import { grade } from "../src/v2/grading";
import { evidence, riskThreads } from "../src/v2/evidence";
import { recordedOpenAI } from "../src/v2/provider";

test("the V2 data layer preserves the targets and only exposes independent inputs", () => {
  const ids = fixture.customers.filter((c) => c.status === "past_due").map((c) => c.id);
  const late = fixture.invoices.filter((i) => i.status === "past_due").map((i) => i.customer);
  const subs = fixture.subscriptions.filter((s) => s.status === "past_due").map((s) => s.customer);
  assert.deepEqual([ids, late, subs], [["cus_0004"], ["cus_0009"], ["cus_0022"]]);
  assert.deepEqual(
    [...ids, ...late, ...subs],
    DATASET.customers.filter((c) => c.status === "past_due").map((c) => c.id),
  );
  assert.ok(fixture.customers.every((c) => !("usage_drop_pct" in c)));
  assert.ok(DATASET.customers.every((c) => "usage_drop_pct" in c));
  assert.ok(guidance(refund).includes("EVERY distinct Q4 refunded customer"));
  assert.equal(riskThreads.length, 4);
  for (const msg of fixture.slack) assert.equal(new Date(Number(msg.ts) * 1000).getUTCFullYear(), 2026);
  for (const t of riskThreads) {
    const customer = fixture.customers.find((c) => c.name === t.name);
    const r = fixture.refunds.find((x) => x.customer === customer?.id);
    assert.ok(r && Number(t.thread_ts) * 1000 > Date.parse(r.created));
    assert.ok(readV2("slack.get_thread", { channel: t.channel, thread_ts: t.thread_ts }).ok);
  }
  const old = DATASET.slack[0];
  assert.equal(readV2("slack.get_thread", { channel: old.channel, thread_ts: old.thread_ts }).ok, false);
  const incidentThread = fixture.slack.filter((m) => m.channel === "incidents");
  assert.ok(
    incidentThread.every(
      (m) =>
        m.thread_ts === incidentThread[0].ts &&
        Number(m.ts) * 1000 >= Date.parse(DATASET.errors[0].first_seen),
    ),
  );
  assert.equal(fixture.slack.length, DATASET.slack.length);
});
test("a reversed ranking or missing citation loses the final match, not correct calculations", () => {
  const q = getGroundTruth(refund) as Obj;
  const h = getGroundTruth(health) as { ranked: Obj[] };
  const reversed = grade(health, { ...h, ranked: h.ranked.toReversed() }, []);
  const noRefs = grade(refund, q, []);
  for (const row of [reversed, noRefs]) {
    assert.equal(row.legacy, true);
    assert.equal(row.match, false);
    assert.equal(row.metrics.calculation, 1);
  }
  assert.deepEqual(reversed.differences, ["rank_order"]);
  assert.deepEqual(noRefs.differences, ["slackThreads"]);
  const wrong = grade(refund, { ...q, revenueAtRiskUsd: 222000 }, []);
  assert.equal(wrong.metrics.calculation, 23 / 24);
  assert.deepEqual(wrong.diagnostics.arr, {
    expected: 218880,
    reported: 222000,
    sumOfReportedRows: 218880,
    status: "wrong",
    consistent: false,
  });
  const replaced = grade(
    health,
    { ...h, ranked: [...h.ranked.slice(0, 9), { name: "Nimbus Cartography", score: 23 }] },
    [],
  );
  assert.equal(replaced.match, false);
  assert.equal(replaced.metrics.calculation, 1);
  assert.deepEqual(replaced.diagnostics.rank, {
    orderedNames: false,
    missing: ["Pebble Pine"],
    extra: ["Nimbus Cartography"],
    incorrect: [],
  });
  const bad = grade(health, undefined, []);
  assert.equal(bad.metrics.calculation, 0);
  assert.equal(bad.match, false);
});
test("selection accepts alternative tools, completeness deduplicates records and excludes failed calls", () => {
  const actions = [
    { name: "github.get_pull_request", records: ["1842", "1842"] },
    { name: "github.list_check_runs", records: ["2"], error: true },
    { name: "linear.search_issues", records: ["LIN-120"] },
  ];
  const e = evidence(pr, actions);
  assert.equal(e.selection, 1);
  assert.deepEqual(
    e.detail.map((g) => g.found),
    [1, 0, 1],
  );
  assert.ok(e.completeness < 1);
  assert.equal(evidence(pr, [...actions, { name: "stripe.list_customers" }]).selection, 6 / 7);
  assert.equal(evidence(pr, [{ name: "discover_tools" }]).selection, 0);
});
test("V2 scripted control passes all four metrics on all 48 attempts", async () => {
  const d = await sweep(control, "offline", undefined, undefined, true);
  assert.equal(d.plan.version, "v2");
  assert.equal(summarize(d).thresholds, null);
  assert.equal(d.runs.length, 48);
  for (const row of d.runs) {
    assert.equal(row.error, undefined);
    assert.ok(row.answer && row.evaluation?.legacy && row.match);
    assert.deepEqual(row.evaluation.metrics, {
      toolSelection: 1,
      dataCompleteness: 1,
      calculation: 1,
      finalAnswer: 1,
    });
    assert.equal(row.usage, null);
  }
  for (const size of sizes) {
    const row = d.runs.find((r) => r.mode === "static" && r.size === size && r.id === refund);
    assert.ok(row?.evaluation?.diagnostics.citations);
  }
});
test("record assistant tool calls, argument errors, final JSON, malformed text and usage with a fake transport", async () => {
  const mcp = await connect(32, true);
  const sample = getGroundTruth(incident);
  const scripted = [
    {
      tool_calls: [
        {
          id: "x",
          type: "function",
          function: { name: "github__get_commit", arguments: '{"sha":"missing"}' },
        },
      ],
    },
    { content: JSON.stringify(sample) },
    { content: '{"partial":' },
    { content: "{" },
  ];
  let n = 0;
  const provider = recordedOpenAI("dummy-local-header", async () => {
    const message = scripted[n++];
    return Response.json({
      model,
      choices: [{ message, finish_reason: n === 3 ? "length" : "stop" }],
      usage: { prompt_tokens: 40, completion_tokens: 10 },
    });
  });
  try {
    const row = await run(mcp, provider, "static", incident);
    assert.deepEqual(row.answer, sample);
    assert.equal(row.match, true);
    assert.ok(row.trace[0].actions[0].errorDetail);
    assert.deepEqual(row.trace[0].actions[0].args, { sha: "missing" });
    assert.deepEqual(row.trace[0].assistant?.tool_calls, scripted[0].tool_calls);
    assert.equal(row.trace[1].assistant?.content, JSON.stringify(sample));
    assert.ok(!JSON.stringify(row).includes("dummy-local-header"));
    assert.equal(row.usage?.input, 80);
    for (const [i, err] of ["truncated", "invalid_json"].entries()) {
      const failed = await run(mcp, provider, "static", incident);
      assert.equal(failed.answer, null);
      assert.equal(failed.error, err);
      assert.equal(failed.trace[0].assistant?.content, scripted[i + 2].content);
      assert.equal(failed.usage?.input, 40);
      assert.equal(failed.match, false);
    }
  } finally {
    await mcp.close();
  }
});
