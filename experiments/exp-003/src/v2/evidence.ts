import { Q4_END, Q4_START, STALE_BEFORE } from "../../../exp-001/src/lib/data/dataset";
import type { ScenarioId } from "../../../exp-001/src/lib/types";
import { object } from "../../../exp-002/src/contract";
import { fixture as d, health, incident, pr, refund } from "./fixtures";

const sources = {
  customers: ["stripe.list_customers", "stripe.get_customer"],
  refunds: ["stripe.list_refunds"],
  invoices: ["stripe.list_invoices", "stripe.get_invoice"],
  subscriptions: ["stripe.list_subscriptions"],
  tickets: ["linear.list_issues", "linear.search_issues", "linear.get_issue"],
  messages: ["slack.search_messages", "slack.get_thread", "slack.get_channel_history"],
  pulls: ["github.list_pull_requests", "github.get_pull_request"],
  checks: ["github.list_check_runs"],
  errors: ["telemetry.query_errors", "telemetry.get_error_group"],
  deployments: ["github.list_deployments"],
  usage: ["telemetry.query_metrics"],
};
type Group = keyof typeof sources;
const route = new Map(
  Object.entries(sources).flatMap(([group, names]) => names.map((n) => [n, group as Group] as const)),
);
const supporting: Record<ScenarioId, string[]> = {
  [refund]: [
    "slack.list_channels",
    "stripe.list_charges",
    "stripe.list_invoices",
    "stripe.get_invoice",
    "linear.list_labels",
    "linear.list_comments",
  ],
  [health]: ["linear.list_labels", "linear.list_comments"],
  [pr]: ["github.list_commits", "github.get_commit", "github.list_reviews", "linear.list_comments"],
  [incident]: [
    "slack.list_channels",
    "github.get_commit",
    "github.list_commits",
    "telemetry.list_alerts",
    "telemetry.list_services",
    "telemetry.get_trace",
  ],
};
const q4 = d.refunds.filter((r) => r.created >= Q4_START && r.created <= Q4_END);
const audited = d.customers.filter((c) => q4.some((r) => r.customer === c.id));
const open = d.issues.filter((i) => i.state !== "done" && i.state !== "canceled");
const high = open.filter((i) => i.priority <= 2 && audited.some((c) => i.labels.includes(c.slug)));
export const riskThreads = audited
  .filter((c) => high.some((i) => i.labels.includes(c.slug)))
  .flatMap((c) =>
    d.slack
      .filter(
        (m) =>
          m.channel === "cs-escalations" &&
          m.thread_ts &&
          m.text.includes(c.name) &&
          /renewal|churn|cancel/i.test(m.text),
      )
      .map((m) => ({ name: c.name, channel: m.channel, thread_ts: m.thread_ts as string })),
  );
const pulls = d.pulls.filter((p) => p.state === "open");
const failures = d.checks.filter(
  (c) => c.conclusion === "failure" && pulls.some((p) => p.number === c.pull_number),
);
const spike = d.errors.find((e) => e.id === "err_hmac");
if (!spike) throw Error("Missing incident");
const deploy = d.deployments.find((t) => t.sha === spike.release_sha && t.environment === "production");
if (!deploy) throw Error("Missing release");
const required: Record<ScenarioId, Partial<Record<Group, string[]>>> = {
  [refund]: {
    refunds: q4.map((r) => r.id),
    customers: audited.map((c) => c.id),
    tickets: high.map((i) => i.identifier),
    messages: riskThreads.map((t) => t.thread_ts),
  },
  [pr]: {
    pulls: pulls.map((p) => String(p.number)),
    checks: failures.map((c) => String(c.id)),
    tickets: open
      .filter(
        (i) =>
          i.updatedAt < STALE_BEFORE &&
          pulls.some(
            (p) => p.linked_issue === i.identifier && failures.some((c) => c.pull_number === p.number),
          ),
      )
      .map((i) => i.identifier),
  },
  [incident]: {
    errors: [spike.id],
    deployments: [deploy.id],
    messages: d.slack
      .filter(
        (m) =>
          m.channel === "incidents" &&
          [spike.fingerprint, deploy.id, deploy.sha].some((x) => m.text.includes(x)),
      )
      .map((m) => m.ts),
  },
  [health]: {
    customers: d.customers.map((c) => c.id),
    invoices: d.invoices.filter((i) => i.status === "past_due").map((i) => i.id),
    subscriptions: d.subscriptions.filter((s) => s.status === "past_due").map((s) => s.id),
    tickets: open.filter((i) => d.customers.some((c) => i.labels.includes(c.slug))).map((i) => i.identifier),
    usage: d.metrics.filter((m) => m.metric === "api_requests").map((m) => `${m.account_slug}/${m.window}`),
  },
};
export function recordKeys(name: string, data: unknown): string[] {
  const group = route.get(name);
  if (!group) return [];
  const keys = new Set<string>();
  for (const r of Array.isArray(data) ? data : [data]) {
    if (!object(r)) continue;
    const value =
      group === "usage"
        ? r.metric === "api_requests"
          ? `${r.account_slug}/${r.window}`
          : null
        : group === "messages"
          ? r.ts
          : group === "tickets"
            ? r.identifier
            : group === "pulls"
              ? r.number
              : r.id;
    if (value != null) keys.add(String(value));
  }
  return [...keys];
}

export function evidence(id: ScenarioId, actions: { name: string; records?: string[]; error?: boolean }[]) {
  const groups = Object.keys(required[id]) as Group[];
  const used = new Set<Group>();
  const extra = new Set<string>();
  const returned = new Map<Group, Set<string>>();
  for (const a of actions) {
    if (a.name === "discover_tools" || supporting[id].includes(a.name)) continue;
    const g = route.get(a.name);
    if (!g || !groups.includes(g)) {
      extra.add(a.name);
      continue;
    }
    used.add(g);
    if (a.error) continue;
    const records = returned.get(g) ?? new Set<string>();
    for (const key of a.records ?? []) records.add(key);
    returned.set(g, records);
  }
  const detail = groups.map((group) => {
    const ids = required[id][group] ?? [];
    if (!ids.length) throw Error(`Empty evidence group ${group}`);
    const missing = ids.filter((key) => !returned.get(group)?.has(key));
    return {
      group,
      selected: used.has(group),
      found: ids.length - missing.length,
      total: ids.length,
      missing,
    };
  });
  return {
    selection: (2 * used.size) / (used.size + groups.length + extra.size),
    completeness: detail.reduce((sum, g) => sum + g.found / g.total, 0) / groups.length,
    detail,
    extra: [...extra],
  };
}
