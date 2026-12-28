import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { DATASET } from "../../exp-001/src/lib/data/dataset";
import { matchesGroundTruth } from "../../exp-001/src/lib/engines/compare";
import { getGroundTruth } from "../../exp-001/src/lib/scenarios/ground-truth";
import { model, type Obj } from "../../exp-002/src/contract";
import { openAI } from "../../exp-002/src/live";
import { mismatchedFields, score } from "../../exp-002/src/score";
import { connect, sizes } from "../src/catalog";
import { run, type Mode } from "../src/run";
import { fixture } from "../src/v2/fixtures";

const refund = "q4-churn-refund-audit";
const health = "enterprise-health-scoring";
type Question = typeof refund | typeof health;
const sql = readFileSync("audit/ledger.sql", "utf8");
type Row = {
  name: string;
  mrr: number;
  arr: number;
  refunded: number;
  p1: number;
  p2: number;
  at_risk: number;
  score: number;
  position: number;
  refund_count: number;
  risk_count: number;
  total_at_risk: number;
  drop_pct: number;
  billing: number;
};
function ledger(data: object) {
  const db = new DatabaseSync(":memory:");
  try {
    return db.prepare(sql).all(JSON.stringify(data)) as unknown as Row[];
  } finally {
    db.close();
  }
}
function answers(rows: Row[]) {
  const { refund_count, risk_count, total_at_risk } = rows[0];
  const accounts = rows
    .filter((r) => r.refunded)
    .map((r) => ({
      name: r.name,
      arrUsd: r.arr,
      atRisk: !!r.at_risk,
      openHighBugCount: r.p1 + r.p2,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const ranked = rows.slice(0, 10).map(({ name, score }) => ({ name, score }));
  return {
    [refund]: {
      refundedAccountCount: refund_count,
      atRiskAccountCount: risk_count,
      revenueAtRiskUsd: total_at_risk,
      accounts,
    },
    [health]: { accountCount: rows.length, ranked },
  };
}
const facts = ledger(DATASET);
const expected = answers(facts);

test("V2 preserves the Q4 reference and every customer score independently of the model", () => {
  const updated = ledger(fixture);
  assert.deepEqual(answers(updated), expected);
  assert.deepEqual(updated, facts);
});

test("independent SQL agrees exactly with both structured references, including rank and tie breaks", () => {
  assert.equal(facts.length, 48);
  assert.equal(new Set(facts.map((r) => r.name)).size, 48);
  assert.equal(expected[refund].refundedAccountCount, 7);
  assert.equal(expected[refund].atRiskAccountCount, 4);
  assert.equal(expected[refund].revenueAtRiskUsd, 218880);
  assert.equal(facts.filter((r) => r.score === 23).length, 5);
  assert.equal(facts[9].name, "Pebble Pine");
  assert.equal(facts[9].mrr, 1780);
  assert.equal(facts[10].mrr, 1460);
  for (const id of [refund, health] as const) {
    assert.deepEqual(getGroundTruth(id), expected[id]);
    assert.ok(matchesGroundTruth(id, expected[id]));
    assert.ok(score(id, expected[id]).match);
    assert.deepEqual(mismatchedFields(id, expected[id]), []);
  }
});

test("incorrect totals, missing rows, wrong scores and incorrect tie membership fail", () => {
  const q = expected[refund],
    h = expected[health];
  const rank = structuredClone(h.ranked);
  rank[0].score++;
  const cases: [Question, Obj, string][] = [
    [refund, { ...q, revenueAtRiskUsd: q.revenueAtRiskUsd + 1 }, "revenueAtRiskUsd"],
    [refund, { ...q, accounts: q.accounts.filter((a) => a.atRisk) }, "accounts"],
    [health, { ...h, ranked: rank }, "ranked"],
    [health, { ...h, ranked: h.ranked.slice(0, 9) }, "ranked"],
    [
      health,
      { ...h, ranked: [...h.ranked.slice(0, 9), { name: facts[10].name, score: facts[10].score }] },
      "ranked",
    ],
  ];
  for (const [id, answer, field] of cases) {
    assert.equal(matchesGroundTruth(id, answer), false);
    assert.deepEqual(mismatchedFields(id, answer), [field]);
  }
});

test("document the original checker's blind spots without changing the archived scores", () => {
  const reversed = { ...expected[health], ranked: expected[health].ranked.toReversed() };
  assert.equal(score(health, expected[health]).rankOrder, true);
  assert.equal(score(health, reversed).rankOrder, false);
  assert.equal(matchesGroundTruth(health, reversed), true);
  const q = expected[refund];
  assert.equal(matchesGroundTruth(refund, q), true);
  assert.equal(score(refund, q).slackEvidence, false);
  assert.ok(matchesGroundTruth(refund, { ...q, revenueAtRiskUsd: "218880" }));
  assert.ok(!matchesGroundTruth(refund, { ...q, revenueAtRiskUsd: "$218,880" }));
});

test("Slack IDs resolve, but the four supporting threads have 2024 timestamps", async () => {
  const mcp = await connect(12);
  const signal = AbortSignal.timeout(5000);
  try {
    const response = await mcp.call("slack.search_messages", { query: "refund churn cancel" }, signal);
    assert.equal(response.error, false);
    const messages = response.data as typeof DATASET.slack;
    const q = structuredClone(expected[refund]);
    for (const row of q.accounts.filter((a) => a.atRisk)) {
      const thread = messages.find((m) => m.text.includes(row.name) && m.thread_ts);
      assert.ok(thread?.thread_ts);
      const ref = { channel: thread.channel, thread_ts: thread.thread_ts };
      assert.equal(new Date(Number(ref.thread_ts) * 1000).getUTCFullYear(), 2024);
      const fetched = await mcp.call("slack.get_thread", ref, signal);
      assert.equal(fetched.error, false);
      assert.ok(Array.isArray(fetched.data) && fetched.data.some((m) => m.ts === thread.ts));
      Object.assign(row, { slackThreads: [ref] });
    }
    assert.equal(score(refund, q).slackEvidence, true);
  } finally {
    await mcp.close();
  }
});

test("Stripe customer rows duplicate the usage and billing signals for this seed", () => {
  for (const account of DATASET.customers) {
    const row = facts.find((r) => r.name === account.name);
    assert.ok(row);
    assert.equal(row.drop_pct, account.usage_drop_pct);
    assert.equal(!!row.billing, account.status === "past_due");
  }
});

// Supply deterministic requests through the production adapter's injected
// transport. SQL sees only the MCP records delivered in the following request.
// Response envelope counts below are local test placeholders, never pilot data.
function offlineAdapter(id: Question, mode: Mode) {
  const reads: [string, string, Obj][] = [
    ["customers", "stripe.list_customers", {}],
    ["issues", "linear.list_issues", { state: "open" }],
  ];
  if (id === refund)
    reads.push([
      "refunds",
      "stripe.list_refunds",
      { created_gte: "2026-10-01T00:00:00.000Z", created_lte: "2026-12-31T23:59:59.999Z" },
    ]);
  else
    reads.push(
      ["invoices", "stripe.list_invoices", {}],
      ["subscriptions", "stripe.list_subscriptions", {}],
      ["metrics", "telemetry.query_metrics", { metric: "api_requests" }],
    );
  const call = (name: string, args: Obj, key: string) => ({
    id: key,
    type: "function",
    function: { name: name.replace(".", "__"), arguments: JSON.stringify(args) },
  });
  let verified = false;
  const provider = openAI("offline-only", async (_, options) => {
    const body = JSON.parse(String(options?.body));
    const records = Object.fromEntries(
      body.messages
        .filter((m: Obj) => m.role === "tool")
        .map((m: Obj) => [m.tool_call_id, JSON.parse(String(m.content))]),
    );
    let message: Obj;
    if (mode === "dynamic" && !Object.keys(records).length) {
      message = {
        tool_calls: reads.map(([key, name]) => call("discover_tools", { query: name }, `find-${key}`)),
      };
    } else if (!records.customers) {
      message = { tool_calls: reads.map(([key, name, args]) => call(name, args, key)) };
    } else {
      assert.deepEqual(records.customers, DATASET.customers);
      assert.deepEqual(
        records.issues,
        DATASET.issues.filter((i) => i.state !== "done" && i.state !== "canceled"),
      );
      if (id === refund) {
        assert.deepEqual(
          records.refunds,
          DATASET.refunds.filter((r) => r.created >= "2026-10-01" && r.created < "2027-01-01"),
        );
      } else {
        assert.deepEqual(records.subscriptions, DATASET.subscriptions);
        assert.deepEqual(records.invoices, DATASET.invoices);
        assert.deepEqual(
          records.metrics,
          DATASET.metrics.filter((m) => m.metric === "api_requests"),
        );
      }
      const actual = answers(ledger(records))[id];
      assert.deepEqual(actual, expected[id]);
      verified = true;
      message = { content: JSON.stringify({ ...actual, summary: "Offline positive control" }) };
    }
    return Response.json({
      model,
      usage: { prompt_tokens: 1, completion_tokens: 1 },
      choices: [{ message }],
    });
  });
  return { provider, verified: () => verified };
}
for (const size of sizes) {
  test(`SQL over delivered MCP records passes both tasks in both modes at ${size} tools`, async () => {
    const mcp = await connect(size);
    try {
      for (const id of [refund, health] as const)
        for (const mode of ["static", "dynamic"] as const) {
          const mock = offlineAdapter(id, mode);
          const attempt = await run(mcp, mock.provider, mode, id);
          assert.equal(attempt.error, undefined, `${mode} ${id} at ${size}`);
          assert.ok(mock.verified());
          assert.equal(attempt.match, true);
          assert.ok(attempt.trace.every((t) => t.actions.every((a) => !a.error)));
        }
    } finally {
      await mcp.close();
    }
  });
}
