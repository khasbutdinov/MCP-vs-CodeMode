// Deterministic HTTP exercise. No model, dataset reads, answer key or scenario ID.
import {
  INCIDENT_WINDOW_END,
  INCIDENT_WINDOW_START,
  Q4_END,
  Q4_START,
  STALE_BEFORE,
  type GithubCheck,
  type GithubCommit,
  type GithubDeployment,
  type GithubPull,
  type LinearIssue,
  type SlackMessage,
  type StripeCustomer,
  type StripeInvoice,
  type StripeRefund,
  type StripeSubscription,
  type TelemetryError,
  type TelemetryMetricPoint,
} from "../../exp-001/src/lib/data/dataset";
import { facts, type Context, type Obj, type Provider, type Turn } from "./contract";
import { HARD } from "./hard";
import { hardQueries, solveHard } from "./hard-demo";
import { MEDIUM } from "./medium";
import { mediumQueries, solveMedium } from "./medium-demo";

const fields = {
  "stripe.list_refunds": ["id", "customer", "status", "amount_usd"],
  "stripe.list_customers": ["id", "name", "slug", "mrr_usd", "status"],
  "stripe.list_invoices": ["id", "customer", "status", "amount_due_usd"],
  "stripe.list_subscriptions": ["id", "customer", "status"],
  "linear.list_issues": ["identifier", "priority", "labels", "updatedAt", "assignee"],
  "slack.list_users": ["name", "tz"],
  "slack.get_channel_history": ["ts", "channel", "thread_ts", "text"],
  "slack.search_messages": ["ts", "channel", "thread_ts", "text"],
  "github.list_pull_requests": ["number", "title", "linked_issue", "head_sha"],
  "github.list_check_runs": ["id", "pull_number", "conclusion", "sha"],
  "github.list_deployments": ["id", "service", "created_at", "sha", "status"],
  "github.list_commits": ["sha", "pull_number"],
  "github.list_reviews": ["pull_number", "state"],
  "telemetry.query_errors": ["id", "service", "fingerprint", "first_seen", "count", "release_sha"],
  "telemetry.query_metrics": ["account_slug", "window", "value"],
} as const;
export type Source = keyof typeof fields;
type Rows = {
  "stripe.list_refunds": StripeRefund;
  "stripe.list_customers": StripeCustomer;
  "stripe.list_invoices": StripeInvoice;
  "stripe.list_subscriptions": StripeSubscription;
  "linear.list_issues": LinearIssue;
  "slack.list_users": { name: string; tz: string };
  "slack.get_channel_history": SlackMessage;
  "slack.search_messages": SlackMessage;
  "github.list_pull_requests": GithubPull;
  "github.list_check_runs": GithubCheck;
  "github.list_deployments": GithubDeployment;
  "github.list_commits": GithubCommit;
  "github.list_reviews": { pull_number: number; state: string };
  "telemetry.query_errors": TelemetryError;
  "telemetry.query_metrics": TelemetryMetricPoint;
};
export type Row<K extends Source> = Pick<Rows[K], Extract<(typeof fields)[K][number], keyof Rows[K]>>;
export type Query = [Source, Obj];

function queries(question: string): Query[] {
  const customers: Query = ["stripe.list_customers", { limit: 100 }];
  const issues: Query = ["linear.list_issues", { state: "open", limit: 200 }];
  if (/refunded/i.test(question))
    return [
      ["stripe.list_refunds", { created_gte: Q4_START, created_lte: Q4_END }],
      customers,
      issues,
      ["slack.search_messages", { query: "refund churn cancel" }],
    ];
  if (/pull requests/i.test(question))
    return [
      ["github.list_pull_requests", { state: "open" }],
      ["github.list_check_runs", { conclusion: "failure" }],
      ["linear.list_issues", { state: "open", updated_before: STALE_BEFORE, limit: 200 }],
    ];
  if (/error spike/i.test(question))
    return [
      ["telemetry.query_errors", { since: INCIDENT_WINDOW_START, until: INCIDENT_WINDOW_END }],
      ["github.list_deployments", { environment: "production" }],
      ["slack.search_messages", { channel: "incidents", query: "deploy spike" }],
    ];
  if (/usage drop/i.test(question))
    return [
      customers,
      ["stripe.list_invoices", { status: "past_due" }],
      ["stripe.list_subscriptions", { status: "past_due" }],
      issues,
      ["telemetry.query_metrics", { metric: "api_requests" }],
    ];
  throw Error("Unknown demo question");
}

function scripted({ role, input, history }: Context): Turn {
  const coordinator = role === "coordinator";
  const hard = HARD.find((t) => t.question === input.question);
  const medium = MEDIUM.find((t) => t.question === input.question);
  if (!history.length) {
    const jobs = medium ? mediumQueries(medium.id) : hard ? hardQueries(hard.id) : queries(input.question);
    const names = [...new Set(jobs.map(([name]) => name.split(".")[0]))];
    const calls: [string, Obj][] = coordinator
      ? names.map((name) => [name, { task: `Gather relevant ${name} facts with source IDs.` }])
      : jobs.filter(([name]) => role === "direct" || name.startsWith(`${role}.`));
    return { calls: calls.map(([name, args], i) => ({ name, args, id: String(i) })) };
  }
  const { calls, results } = history[0];
  const records = results.flatMap((value, i) => {
    if (coordinator) return facts(value).facts;
    const source = calls[i].name as Source;
    const keys = fields[source];
    return (value as Obj[]).map((row) => ({
      source,
      recordId:
        source === "telemetry.query_metrics" ? `${row.account_slug}:${row.window}` : String(row[keys[0]]),
      ...Object.fromEntries(keys.map((key) => [key, row[key]])),
    }));
  });
  if (!coordinator && role !== "direct") return { answer: { facts: records } };
  function rows<K extends Source>(name: K) {
    return records.filter((row) => row.source === name) as unknown as Row<K>[];
  }
  if (hard) return { answer: solveHard(hard.id, rows) };
  if (medium) return { answer: solveMedium(medium.id, rows) };
  const issues = rows("linear.list_issues");
  const messages = rows("slack.search_messages");
  const customers = rows("stripe.list_customers");

  if (/refunded/i.test(input.question)) {
    const refunded = new Set(rows("stripe.list_refunds").map((r) => r.customer));
    const accounts = customers
      .filter((c) => refunded.has(c.id))
      .map((c) => {
        const openHighBugCount = issues.filter((i) => i.priority <= 2 && i.labels.includes(c.slug)).length;
        const atRisk = openHighBugCount > 0;
        const slackThreads = atRisk
          ? messages
              .filter((m) => m.text.includes(c.name) && m.thread_ts)
              .map((m) => ({ channel: m.channel, thread_ts: m.thread_ts }))
          : [];
        return { name: c.name, arrUsd: c.mrr_usd * 12, openHighBugCount, atRisk, slackThreads };
      });
    const risk = accounts.filter((a) => a.atRisk);
    return {
      answer: {
        refundedAccountCount: refunded.size,
        atRiskAccountCount: risk.length,
        revenueAtRiskUsd: risk.reduce((sum, a) => sum + a.arrUsd, 0),
        accounts,
        summary: `${risk.length} accounts at risk`,
      },
    };
  }
  if (/pull requests/i.test(input.question)) {
    const failures = new Set(rows("github.list_check_runs").map((r) => r.pull_number));
    const flagged = rows("github.list_pull_requests")
      .filter((pr) => failures.has(pr.number) && issues.some((i) => i.identifier === pr.linked_issue))
      .map((pr) => ({ number: pr.number, title: pr.title, linkedIssue: pr.linked_issue }));
    return {
      answer: { flagged, flaggedCount: flagged.length, summary: `${flagged.length} stale PRs failing CI` },
    };
  }
  if (/error spike/i.test(input.question)) {
    const spike = rows("telemetry.query_errors").sort((a, b) => b.count - a.count)[0];
    const deploy = rows("github.list_deployments")
      .filter((d) => d.service === spike.service && d.created_at <= spike.first_seen)
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    return {
      answer: {
        spikeFingerprint: spike.fingerprint,
        culpritDeployId: deploy.id,
        culpritSha: deploy.sha,
        slackCorroborated: messages.some((m) =>
          [deploy.id, deploy.sha, spike.fingerprint].some((s) => m.text.includes(s)),
        ),
        summary: `${spike.service} · ${spike.count} errors`,
      },
    };
  }
  const pastDue = new Set(
    [...rows("stripe.list_invoices"), ...rows("stripe.list_subscriptions")].map((r) => r.customer),
  );
  const metrics = rows("telemetry.query_metrics");
  const scores = customers.map((c) => {
    const usage = metrics.filter((m) => m.account_slug === c.slug);
    const prior = usage.find((m) => m.window === "prior_30d")?.value;
    const last = usage.find((m) => m.window === "last_30d")?.value;
    const drop = prior && last !== undefined ? Math.round((100 * (prior - last)) / prior) : 0;
    const tickets = issues.filter((i) => i.labels.includes(c.slug));
    let score = Math.min(12, tickets.length * 3);
    score += drop >= 30 ? 35 : drop >= 15 ? 20 : 0;
    if (pastDue.has(c.id) || c.status === "past_due") score += 25;
    if (tickets.some((i) => i.priority === 1)) score += 20;
    if (tickets.some((i) => i.priority === 2)) score += 12;
    return { name: c.name, score, mrr: c.mrr_usd };
  });
  const ranked = scores
    .sort((a, b) => b.score - a.score || b.mrr - a.mrr)
    .slice(0, 10)
    .map(({ name, score }) => ({ name, score }));
  return { answer: { accountCount: scores.length, ranked, summary: `Highest risk: ${ranked[0].name}` } };
}

export const demo: Provider = {
  mode: "demo",
  prepare(ctx) {
    return { estimatedInput: 0, execute: async () => scripted(ctx) };
  },
};
