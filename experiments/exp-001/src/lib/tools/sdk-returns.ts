/**
 * Exact TypeScript return types for Code Mode discovery stubs.
 * These match the JSON objects/arrays resolved by `await namespace.method(args)`
 * in the sandbox. List methods return bare arrays, not `{ data: ... }` wrappers.
 * Stripe amounts are USD (not cents). Linear timestamps are camelCase;
 * GitHub, Stripe, Slack, and telemetry timestamps are snake_case except Slack `ts`.
 */

export type SdkInterfaceDef = {
  name: string;
  source: string;
};

const INTERFACES: Record<string, SdkInterfaceDef> = {
  GithubPullRequest: {
    name: "GithubPullRequest",
    source: `interface GithubPullRequest {
  number: number;
  title: string;
  body: string;
  state: "open" | "closed";
  draft: boolean;
  user: string;
  /** ISO-8601 UTC */
  created_at: string;
  /** ISO-8601 UTC */
  updated_at: string;
  head_sha: string;
  base: string;
  linked_issue: string | null;
}`,
  },
  GithubCommit: {
    name: "GithubCommit",
    source: `interface GithubCommit {
  sha: string;
  message: string;
  author: string;
  /** ISO-8601 UTC */
  date: string;
  files: string[];
  pull_number: number | null;
}`,
  },
  GithubCheckRun: {
    name: "GithubCheckRun",
    source: `interface GithubCheckRun {
  id: number;
  pull_number: number;
  name: string;
  status: "completed" | "in_progress" | "queued";
  conclusion: "success" | "failure" | "neutral" | "cancelled" | null;
  sha: string;
  /** ISO-8601 UTC, or null if the check has not finished */
  completed_at: string | null;
}`,
  },
  GithubDeployment: {
    name: "GithubDeployment",
    source: `interface GithubDeployment {
  id: string;
  sha: string;
  environment: "production" | "staging";
  service: string;
  /** ISO-8601 UTC */
  created_at: string;
  status: "success" | "failure";
  creator: string;
}`,
  },
  GithubReview: {
    name: "GithubReview",
    source: `interface GithubReview {
  pull_number: number;
  reviewer: string;
  state: "approved" | "changes_requested" | "pending";
  /** ISO-8601 UTC */
  submitted_at: string;
}`,
  },
  LinearIssue: {
    name: "LinearIssue",
    source: `interface LinearIssue {
  id: string;
  identifier: string;
  title: string;
  description: string;
  state: "backlog" | "todo" | "in_progress" | "done" | "canceled";
  /** 1 urgent, 2 high, 3 medium, 4 low */
  priority: 1 | 2 | 3 | 4;
  labels: string[];
  assignee: string;
  team: string;
  /** ISO-8601 UTC */
  createdAt: string;
  /** ISO-8601 UTC */
  updatedAt: string;
  url: string;
}`,
  },
  LinearComment: {
    name: "LinearComment",
    source: `interface LinearComment {
  id: string;
  /** Linear identifier such as LIN-441 */
  issue: string;
  body: string;
  author: string;
  /** ISO-8601 UTC */
  createdAt: string;
}`,
  },
  LinearProject: {
    name: "LinearProject",
    source: `interface LinearProject {
  id: string;
  name: string;
  team: string;
  status: "planned" | "started" | "paused" | "completed";
  lead: string;
  /** Calendar date YYYY-MM-DD */
  target: string;
}`,
  },
  LinearTeam: {
    name: "LinearTeam",
    source: `interface LinearTeam {
  key: string;
  members: string[];
  open_issues: number;
}`,
  },
  StripeCustomer: {
    name: "StripeCustomer",
    source: `interface StripeCustomer {
  id: string;
  name: string;
  slug: string;
  email: string;
  plan: "growth" | "business" | "enterprise";
  /** Monthly recurring revenue in USD, not cents */
  mrr_usd: number;
  status: "active" | "past_due" | "canceled";
  /** ISO-8601 UTC */
  created: string;
  /** Percent, e.g. 38 means 38% */
  usage_drop_pct: number;
}`,
  },
  StripeInvoice: {
    name: "StripeInvoice",
    source: `interface StripeInvoice {
  id: string;
  customer: string;
  /** Amount due in USD, not cents */
  amount_due_usd: number;
  status: "paid" | "open" | "past_due" | "uncollectible" | "void";
  /** ISO-8601 UTC */
  created: string;
  /** Billing period YYYY-MM */
  period: string;
}`,
  },
  StripeRefund: {
    name: "StripeRefund",
    source: `interface StripeRefund {
  id: string;
  customer: string;
  /** Refund amount in USD, not cents */
  amount_usd: number;
  reason: string;
  status: "succeeded" | "pending";
  /** ISO-8601 UTC */
  created: string;
  invoice: string;
}`,
  },
  StripeSubscription: {
    name: "StripeSubscription",
    source: `interface StripeSubscription {
  id: string;
  customer: string;
  status: "active" | "past_due" | "canceled" | "unpaid";
  /** Monthly recurring revenue in USD, not cents */
  mrr_usd: number;
  /** ISO-8601 UTC */
  current_period_end: string;
}`,
  },
  StripeCharge: {
    name: "StripeCharge",
    source: `interface StripeCharge {
  id: string;
  customer: string;
  /** Charge amount in USD, not cents */
  amount_usd: number;
  invoice: string;
  refunded: boolean;
  /** ISO-8601 UTC */
  created: string;
}`,
  },
  SlackChannel: {
    name: "SlackChannel",
    source: `interface SlackChannel {
  name: string;
  topic: string;
  members: number;
}`,
  },
  SlackMessage: {
    name: "SlackMessage",
    source: `interface SlackMessage {
  /** Slack timestamp string, e.g. "1734531720.000700" */
  ts: string;
  channel: string;
  user: string;
  text: string;
  thread_ts: string | null;
  reply_count: number;
}`,
  },
  SlackUser: {
    name: "SlackUser",
    source: `interface SlackUser {
  id: string;
  name: string;
  role: "engineer" | "csm" | "bot";
  tz: string;
}`,
  },
  TelemetryErrorGroup: {
    name: "TelemetryErrorGroup",
    source: `interface TelemetryErrorGroup {
  id: string;
  service: string;
  fingerprint: string;
  message: string;
  count: number;
  /** ISO-8601 UTC */
  first_seen: string;
  /** ISO-8601 UTC */
  last_seen: string;
  release_sha: string | null;
}`,
  },
  TelemetryMetricPoint: {
    name: "TelemetryMetricPoint",
    source: `interface TelemetryMetricPoint {
  account_slug: string;
  metric: "api_requests" | "active_seats" | "error_rate";
  window: "prior_30d" | "last_30d";
  value: number;
}`,
  },
  TelemetryService: {
    name: "TelemetryService",
    source: `interface TelemetryService {
  name: string;
  owner: string;
  error_budget_remaining_pct: number;
}`,
  },
  TelemetryAlert: {
    name: "TelemetryAlert",
    source: `interface TelemetryAlert {
  id: string;
  service: string;
  severity: "sev1" | "sev2" | "sev3";
  status: "firing" | "resolved";
  title: string;
  sha: string;
  /** ISO-8601 UTC */
  fired_at: string;
}`,
  },
  TelemetryTraceSpan: {
    name: "TelemetryTraceSpan",
    source: `interface TelemetryTraceSpan {
  name: string;
  duration_ms: number;
  error?: string;
}`,
  },
  TelemetryTrace: {
    name: "TelemetryTrace",
    source: `interface TelemetryTrace {
  trace_id: string;
  fingerprint: string;
  service: string;
  release_sha: string | null;
  spans: TelemetryTraceSpan[];
}`,
  },
};

type ToolReturnSpec = {
  /** TypeScript type resolved by await, without the Promise<> wrapper. */
  typeExpr: string;
  interfaces: string[];
};

export const TOOL_RETURN_SPECS: Record<string, ToolReturnSpec> = {
  "github.list_pull_requests": { typeExpr: "GithubPullRequest[]", interfaces: ["GithubPullRequest"] },
  "github.get_pull_request": { typeExpr: "GithubPullRequest", interfaces: ["GithubPullRequest"] },
  "github.list_commits": { typeExpr: "GithubCommit[]", interfaces: ["GithubCommit"] },
  "github.get_commit": { typeExpr: "GithubCommit", interfaces: ["GithubCommit"] },
  "github.list_check_runs": { typeExpr: "GithubCheckRun[]", interfaces: ["GithubCheckRun"] },
  "github.list_deployments": { typeExpr: "GithubDeployment[]", interfaces: ["GithubDeployment"] },
  "github.list_reviews": { typeExpr: "GithubReview[]", interfaces: ["GithubReview"] },
  "linear.list_issues": { typeExpr: "LinearIssue[]", interfaces: ["LinearIssue"] },
  "linear.get_issue": { typeExpr: "LinearIssue", interfaces: ["LinearIssue"] },
  "linear.search_issues": { typeExpr: "LinearIssue[]", interfaces: ["LinearIssue"] },
  "linear.list_comments": { typeExpr: "LinearComment[]", interfaces: ["LinearComment"] },
  "linear.list_projects": { typeExpr: "LinearProject[]", interfaces: ["LinearProject"] },
  "linear.get_team": { typeExpr: "LinearTeam", interfaces: ["LinearTeam"] },
  "linear.list_labels": { typeExpr: "string[]", interfaces: [] },
  "stripe.list_customers": { typeExpr: "StripeCustomer[]", interfaces: ["StripeCustomer"] },
  "stripe.get_customer": { typeExpr: "StripeCustomer", interfaces: ["StripeCustomer"] },
  "stripe.list_invoices": { typeExpr: "StripeInvoice[]", interfaces: ["StripeInvoice"] },
  "stripe.get_invoice": { typeExpr: "StripeInvoice", interfaces: ["StripeInvoice"] },
  "stripe.list_refunds": { typeExpr: "StripeRefund[]", interfaces: ["StripeRefund"] },
  "stripe.list_subscriptions": { typeExpr: "StripeSubscription[]", interfaces: ["StripeSubscription"] },
  "stripe.list_charges": { typeExpr: "StripeCharge[]", interfaces: ["StripeCharge"] },
  "slack.list_channels": { typeExpr: "SlackChannel[]", interfaces: ["SlackChannel"] },
  "slack.search_messages": { typeExpr: "SlackMessage[]", interfaces: ["SlackMessage"] },
  "slack.get_thread": { typeExpr: "SlackMessage[]", interfaces: ["SlackMessage"] },
  "slack.get_channel_history": { typeExpr: "SlackMessage[]", interfaces: ["SlackMessage"] },
  "slack.list_users": { typeExpr: "SlackUser[]", interfaces: ["SlackUser"] },
  "telemetry.query_errors": { typeExpr: "TelemetryErrorGroup[]", interfaces: ["TelemetryErrorGroup"] },
  "telemetry.get_error_group": { typeExpr: "TelemetryErrorGroup", interfaces: ["TelemetryErrorGroup"] },
  "telemetry.query_metrics": { typeExpr: "TelemetryMetricPoint[]", interfaces: ["TelemetryMetricPoint"] },
  "telemetry.list_services": { typeExpr: "TelemetryService[]", interfaces: ["TelemetryService"] },
  "telemetry.list_alerts": { typeExpr: "TelemetryAlert[]", interfaces: ["TelemetryAlert"] },
  "telemetry.get_trace": { typeExpr: "TelemetryTrace", interfaces: ["TelemetryTraceSpan", "TelemetryTrace"] },
};

export function getToolReturnSpec(toolName: string): ToolReturnSpec {
  const spec = TOOL_RETURN_SPECS[toolName];
  if (!spec) throw new Error(`Missing return type for ${toolName}`);
  return spec;
}

export function toolReturnTypeExpr(toolName: string): string {
  return getToolReturnSpec(toolName).typeExpr;
}

export function formatReturnInterfaces(toolNames: string[]): string {
  const seen = new Set<string>();
  const blocks: string[] = [];
  for (const toolName of toolNames) {
    for (const iface of getToolReturnSpec(toolName).interfaces) {
      if (seen.has(iface)) continue;
      seen.add(iface);
      const def = INTERFACES[iface];
      if (!def) throw new Error(`Missing interface ${iface}`);
      blocks.push(def.source);
    }
  }
  return blocks.join("\n\n");
}

/** Property names declared on the return interfaces for a tool, including nested objects. */
export function declaredReturnKeys(toolName: string): string[] {
  const keys = new Set<string>();
  for (const iface of getToolReturnSpec(toolName).interfaces) {
    const source = INTERFACES[iface]?.source ?? "";
    for (const match of source.matchAll(/^\s+([A-Za-z_][A-Za-z0-9_]*)\??:/gm)) {
      keys.add(match[1]!);
    }
  }
  return [...keys];
}
