import { DATASET } from "../../../exp-001/src/lib/data/dataset";
import { liveScenarioGuidance } from "../../../exp-001/src/lib/scenarios/guidance";
import { executeTool } from "../../../exp-001/src/lib/tools/registry";
import type { ScenarioId } from "../../../exp-001/src/lib/types";
import type { Obj, Tool } from "../../../exp-002/src/contract";

export const refund = "q4-churn-refund-audit",
  health = "enterprise-health-scoring",
  pr = "pr-velocity-stale-triage",
  incident = "incident-root-cause";
export function guidance(id: ScenarioId) {
  const base = liveScenarioGuidance(id);
  switch (id) {
    case refund:
      return (
        base +
        " Include exactly one accounts row for EVERY distinct Q4 refunded customer, even when atRisk is false. Use plain JSON numbers in USD, with no currency symbols or thousands separators. For each at-risk customer add slackThreads, an array of {channel, thread_ts} for all Slack threads supporting churn risk for that customer. Use the parent timestamp exactly as a string. For other customers omit slackThreads or use an empty array."
      );
    case health:
      return (
        base +
        " Use JSON numbers. Return the rows in the required order, applying the MRR tie break also at the cutoff. The billing indicators can differ across sources."
      );
    default:
      return base;
  }
}

// Make the three sources independently informative without changing who
// qualifies for the single past-due bonus. All arrays are local to V2.
const customerOnly = "cus_0004",
  invoiceOnly = "cus_0009",
  subscriptionOnly = "cus_0022";
const customers = DATASET.customers.map(({ usage_drop_pct: _unused, ...c }) => ({
  ...c,
  status: c.id === invoiceOnly || c.id === subscriptionOnly ? "active" : c.status,
}));
const invoices = DATASET.invoices.map((i) => ({
  ...i,
  status: i.status === "past_due" && i.customer !== invoiceOnly ? "paid" : i.status,
}));
const subscriptions = DATASET.subscriptions.map((s) => ({
  ...s,
  status: s.customer === customerOnly || s.customer === invoiceOnly ? "active" : s.status,
}));

// All timestamps on a channel receive the same offset, including parent IDs.
function shift(ts: string, channel: string) {
  const [seconds, fraction] = ts.split(".");
  const offset = 730 * 86400 + (channel === "cs-escalations" ? 5 * 86400 : channel === "incidents" ? 600 : 0);
  return `${Number(seconds) + offset}.${fraction}`;
}
const slack = DATASET.slack.map((m) => ({
  ...m,
  ts: shift(m.ts, m.channel),
  thread_ts: m.thread_ts ? shift(m.thread_ts, m.channel) : null,
}));
export const fixture = { ...DATASET, customers, invoices, subscriptions, slack };

export function correctedSchema(tool: Tool) {
  return tool.name === "stripe.list_customers"
    ? {
        ...tool,
        description:
          "List Stripe customers in the sample billing workspace. Includes plan, MRR, status and slug.",
      }
    : tool;
}

function limit(args: Obj, defaultValue: number) {
  return typeof args.limit === "number" && args.limit >= 1
    ? Math.min(200, Math.floor(args.limit))
    : defaultValue;
}
export function readV2(name: string, a: Obj) {
  const ok = (data: unknown) => ({ ok: true as const, data: structuredClone(data) });
  const fail = (error: string) => ({ ok: false as const, error });
  switch (name) {
    case "stripe.list_customers":
      return ok(
        customers
          .filter((c) => (!a.plan || c.plan === a.plan) && (!a.status || c.status === a.status))
          .slice(0, limit(a, 100)),
      );
    case "stripe.get_customer": {
      const row = customers.find((c) => c.id === a.customer_id);
      return row ? ok(row) : fail("customer not found");
    }
    case "stripe.list_invoices":
      return ok(
        invoices
          .filter(
            (i) =>
              (!a.customer || i.customer === a.customer) &&
              (!a.status || i.status === a.status) &&
              (!a.period || i.period === a.period),
          )
          .slice(0, limit(a, 200)),
      );
    case "stripe.get_invoice": {
      const row = invoices.find((i) => i.id === a.invoice_id);
      return row ? ok(row) : fail("invoice not found");
    }
    case "stripe.list_subscriptions":
      return ok(
        subscriptions.filter(
          (s) => (!a.customer || s.customer === a.customer) && (!a.status || s.status === a.status),
        ),
      );
    case "slack.search_messages": {
      const result = executeTool(name, a);
      if (!result.ok) return result;
      const hits = new Set((result.data as typeof slack).map((m) => m.ts));
      return ok(slack.filter((_, i) => hits.has(DATASET.slack[i].ts)));
    }
    case "slack.get_thread": {
      if (!a.channel || !a.thread_ts) return fail("channel and thread_ts are required");
      const hits = slack.filter(
        (m) => m.channel === a.channel && (m.ts === a.thread_ts || m.thread_ts === a.thread_ts),
      );
      return hits.length ? ok(hits) : fail("thread not found");
    }
    case "slack.get_channel_history": {
      if (!a.channel) return fail("channel is required");
      return ok(
        slack
          .filter(
            (m) =>
              m.channel === a.channel &&
              (!a.oldest || m.ts >= String(a.oldest)) &&
              (!a.latest || m.ts <= String(a.latest)),
          )
          .slice(0, limit(a, 50)),
      );
    }
    default:
      return executeTool(name, a);
  }
}
