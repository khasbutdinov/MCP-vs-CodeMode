import type { JsonSchema, ToolDefinition } from "../types";

const str = (description: string): JsonSchema => ({ type: "string", description });
const num = (description: string): JsonSchema => ({ type: "number", description });
const bool = (description: string): JsonSchema => ({ type: "boolean", description });
const obj = (properties: Record<string, JsonSchema>, required: string[] = []): JsonSchema => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});

export const TOOL_DEFINITIONS: ToolDefinition[] = [
  {
    name: "github.list_pull_requests",
    namespace: "github",
    description: "List pull requests for the acme/platform repository. Filter by state, author, or draft flag. Returns number, title, body, SHAs, linked Linear identifier, and timestamps.",
    tags: ["github", "pull", "pulls", "request", "requests", "pr", "prs", "open", "review", "velocity", "ci", "linked", "issue"],
    inputSchema: obj({
      state: { type: "string", enum: ["open", "closed", "all"], description: "PR state filter. Defaults to open." },
      author: str("GitHub login of the pull request author."),
      draft: bool("When set, restrict to draft or ready pull requests."),
      limit: num("Maximum pull requests to return. Defaults to 30."),
    }),
  },
  {
    name: "github.get_pull_request",
    namespace: "github",
    description: "Fetch a single pull request by number, including body, head SHA, draft flag, author login, linked Linear issue, and timestamps.",
    tags: ["github", "pull", "request", "pr", "sha", "linked", "issue", "review"],
    inputSchema: obj({ pull_number: num("Pull request number.") }, ["pull_number"]),
  },
  {
    name: "github.list_commits",
    namespace: "github",
    description: "List commits on acme/platform. Optionally filter by SHA prefix, author, pull request, or ISO-8601 since/until bounds.",
    tags: ["github", "commit", "commits", "sha", "culprit", "history", "release", "releases"],
    inputSchema: obj({
      sha: str("Exact SHA or prefix."),
      author: str("Commit author login."),
      pull_number: num("Restrict to commits associated with a pull request."),
      since: str("ISO-8601 lower bound."),
      until: str("ISO-8601 upper bound."),
      limit: num("Maximum commits to return."),
    }),
  },
  {
    name: "github.get_commit",
    namespace: "github",
    description: "Fetch one commit by SHA, including message, author, changed files, and linked pull request.",
    tags: ["github", "commit", "sha", "culprit", "files", "release"],
    inputSchema: obj({ sha: str("Commit SHA.") }, ["sha"]),
  },
  {
    name: "github.list_check_runs",
    namespace: "github",
    description: "List CI check runs for a pull request or commit SHA. Conclusions include success, failure, neutral, and cancelled.",
    tags: ["github", "ci", "check", "checks", "runs", "failing", "failure", "failed", "status", "pipeline"],
    inputSchema: obj({
      pull_number: num("Pull request number."),
      sha: str("Commit SHA."),
      conclusion: { type: "string", enum: ["success", "failure", "neutral", "cancelled"], description: "Optional conclusion filter." },
    }),
  },
  {
    name: "github.list_deployments",
    namespace: "github",
    description: "List deployments for acme/platform services. Filter by environment, service, SHA, or time window.",
    tags: ["github", "deploy", "deploys", "deployment", "deployments", "release", "releases", "sha", "rollback", "production", "staging", "incident"],
    inputSchema: obj({
      environment: { type: "string", enum: ["production", "staging"], description: "Deployment environment." },
      service: str("Service name such as webhook-ingest or billing-worker."),
      sha: str("Deployed commit SHA."),
      since: str("ISO-8601 lower bound."),
      until: str("ISO-8601 upper bound."),
    }),
  },
  {
    name: "github.list_reviews",
    namespace: "github",
    description: "List review summaries for open or recently updated pull requests, including approval state and reviewer login.",
    tags: ["github", "review", "reviews", "approval", "pull", "pr"],
    inputSchema: obj({
      pull_number: num("Optional pull request number."),
      state: { type: "string", enum: ["approved", "changes_requested", "commented", "pending"], description: "Review state filter." },
    }),
  },
  {
    name: "linear.list_issues",
    namespace: "linear",
    description: "List Linear issues. Filter by state, priority, label, team, assignee, or updated-before timestamp for stale triage.",
    tags: ["linear", "issue", "issues", "bug", "bugs", "ticket", "tickets", "stale", "priority", "high", "urgent", "open", "triage", "health", "account", "accounts"],
    inputSchema: obj({
      state: { type: "string", enum: ["backlog", "todo", "in_progress", "done", "canceled", "open"], description: "Issue state. 'open' means not done or canceled." },
      priority: num("Linear priority: 1 urgent, 2 high, 3 medium, 4 low."),
      label: str("Label slug, often an account identifier."),
      team: str("Team key such as ENG or CS."),
      assignee: str("Assignee handle."),
      updated_before: str("ISO-8601 timestamp. Issues last updated before this are considered stale."),
      limit: num("Maximum issues to return."),
    }),
  },
  {
    name: "linear.get_issue",
    namespace: "linear",
    description: "Fetch a Linear issue by identifier (LIN-123) or internal id, including description, labels, and timestamps.",
    tags: ["linear", "issue", "bug", "ticket", "identifier"],
    inputSchema: obj({
      issue_id: str("Issue identifier or internal id."),
    }, ["issue_id"]),
  },
  {
    name: "linear.search_issues",
    namespace: "linear",
    description: "Full-text search across Linear issue titles, descriptions, and labels.",
    tags: ["linear", "search", "issue", "issues", "bug", "bugs", "ticket", "tickets", "account", "accounts"],
    inputSchema: obj({
      query: str("Search query."),
      limit: num("Maximum hits."),
    }, ["query"]),
  },
  {
    name: "linear.list_comments",
    namespace: "linear",
    description: "List comments on a Linear issue, newest last.",
    tags: ["linear", "comment", "comments", "issue", "discussion"],
    inputSchema: obj({
      issue_id: str("Issue identifier or internal id."),
    }, ["issue_id"]),
  },
  {
    name: "linear.list_projects",
    namespace: "linear",
    description: "List Linear projects with status, lead, and target dates for the engineering and customer-success teams.",
    tags: ["linear", "project", "projects", "roadmap"],
    inputSchema: obj({
      team: str("Optional team key."),
      status: { type: "string", enum: ["planned", "started", "paused", "completed"], description: "Project status." },
    }),
  },
  {
    name: "linear.get_team",
    namespace: "linear",
    description: "Fetch a Linear team by key, including member handles and issue counts.",
    tags: ["linear", "team", "members"],
    inputSchema: obj({ team: str("Team key.") }, ["team"]),
  },
  {
    name: "linear.list_labels",
    namespace: "linear",
    description: "List Linear labels used for account mapping, incident tracking, and CI hygiene.",
    tags: ["linear", "label", "labels", "account", "mapping"],
    inputSchema: obj({
      query: str("Optional substring filter."),
    }),
  },
  {
    name: "stripe.list_customers",
    namespace: "stripe",
    description: "List Stripe customers in the sample billing workspace. Includes plan, MRR, status, slug, and usage drop percentage.",
    tags: ["stripe", "billing", "customer", "customers", "account", "accounts", "arr", "mrr", "subscription", "plan", "revenue", "health", "churn"],
    inputSchema: obj({
      status: { type: "string", enum: ["active", "past_due", "canceled"], description: "Customer status." },
      plan: { type: "string", enum: ["growth", "business", "enterprise"], description: "Plan tier." },
      limit: num("Maximum customers to return. Defaults to 100."),
    }),
  },
  {
    name: "stripe.get_customer",
    namespace: "stripe",
    description: "Retrieve a Stripe customer by id, including plan, MRR, billing email, and account slug used to join Linear and telemetry.",
    tags: ["stripe", "billing", "customer", "account", "arr", "mrr", "slug"],
    inputSchema: obj({ customer_id: str("Stripe customer id.") }, ["customer_id"]),
  },
  {
    name: "stripe.list_invoices",
    namespace: "stripe",
    description: "List invoices. Filter by customer, status, or billing period. Amounts are USD.",
    tags: ["stripe", "billing", "invoice", "invoices", "past_due", "unpaid", "payment", "arr", "health", "problem", "problems"],
    inputSchema: obj({
      customer: str("Stripe customer id."),
      status: { type: "string", enum: ["paid", "open", "past_due", "uncollectible", "void"], description: "Invoice status." },
      period: str("Billing period YYYY-MM."),
      limit: num("Maximum invoices to return."),
    }),
  },
  {
    name: "stripe.get_invoice",
    namespace: "stripe",
    description: "Retrieve a single invoice by id.",
    tags: ["stripe", "billing", "invoice", "payment"],
    inputSchema: obj({ invoice_id: str("Invoice id.") }, ["invoice_id"]),
  },
  {
    name: "stripe.list_refunds",
    namespace: "stripe",
    description: "List refunds. Filter by customer or created_gte / created_lte ISO-8601 bounds. Used for quarterly churn audits.",
    tags: ["stripe", "billing", "refund", "refunds", "refunded", "churn", "customer", "customers", "arr", "revenue", "audit"],
    inputSchema: obj({
      customer: str("Stripe customer id."),
      created_gte: str("ISO-8601 inclusive lower bound."),
      created_lte: str("ISO-8601 inclusive upper bound."),
      limit: num("Maximum refunds to return."),
    }),
  },
  {
    name: "stripe.list_subscriptions",
    namespace: "stripe",
    description: "List subscriptions with status, MRR, and current period end. Useful for past-due and unpaid account health.",
    tags: ["stripe", "billing", "subscription", "subscriptions", "mrr", "arr", "past_due", "unpaid", "health", "account", "problem", "problems"],
    inputSchema: obj({
      customer: str("Stripe customer id."),
      status: { type: "string", enum: ["active", "past_due", "canceled", "unpaid"], description: "Subscription status." },
    }),
  },
  {
    name: "stripe.list_charges",
    namespace: "stripe",
    description: "List recent charges derived from invoices and refunds for a customer or the whole workspace.",
    tags: ["stripe", "billing", "charge", "charges", "refund", "refunds", "payment"],
    inputSchema: obj({
      customer: str("Stripe customer id."),
      refunded: bool("When true, only charges with a matching refund."),
      limit: num("Maximum charges to return."),
    }),
  },
  {
    name: "slack.list_channels",
    namespace: "slack",
    description: "List Slack channels in the sample workspace, including topic and member counts.",
    tags: ["slack", "channel", "channels", "chat", "workspace"],
    inputSchema: obj({
      query: str("Optional channel name substring."),
    }),
  },
  {
    name: "slack.search_messages",
    namespace: "slack",
    description: "Search Slack messages. Supports channel filter and a query string matched against message text.",
    tags: ["slack", "search", "message", "messages", "thread", "threads", "chat", "churn", "refund", "incident", "corroborate", "corroboration"],
    inputSchema: obj({
      query: str("Search query. Space-separated terms are OR-matched when they include refund, churn, cancel, HMAC, or deploy."),
      channel: str("Channel name without hash."),
      limit: num("Maximum messages to return."),
    }, ["query"]),
  },
  {
    name: "slack.get_thread",
    namespace: "slack",
    description: "Fetch a Slack thread by channel and thread timestamp, including parent and replies.",
    tags: ["slack", "thread", "threads", "replies", "corroborate", "corroboration", "incident", "chat"],
    inputSchema: obj({
      channel: str("Channel name without hash."),
      thread_ts: str("Parent message timestamp."),
    }, ["channel", "thread_ts"]),
  },
  {
    name: "slack.get_channel_history",
    namespace: "slack",
    description: "Return recent messages for a channel, optionally bounded by oldest/latest timestamps.",
    tags: ["slack", "channel", "history", "messages", "chat"],
    inputSchema: obj({
      channel: str("Channel name without hash."),
      oldest: str("Oldest timestamp inclusive."),
      latest: str("Latest timestamp inclusive."),
      limit: num("Maximum messages."),
    }, ["channel"]),
  },
  {
    name: "slack.list_users",
    namespace: "slack",
    description: "List Slack users in the sample workspace with role and timezone.",
    tags: ["slack", "user", "users", "people"],
    inputSchema: obj({
      query: str("Optional name substring."),
    }),
  },
  {
    name: "telemetry.query_errors",
    namespace: "telemetry",
    description: "Query error groups. Filter by service, fingerprint, release SHA, or first_seen window. Counts are aggregated over the group lifetime.",
    tags: ["telemetry", "error", "errors", "spike", "spikes", "fingerprint", "metrics", "logs", "latency", "incident", "release", "outage"],
    inputSchema: obj({
      service: str("Service name."),
      fingerprint: str("Error fingerprint."),
      release_sha: str("Release commit SHA."),
      since: str("ISO-8601 lower bound on first_seen or last_seen overlap."),
      until: str("ISO-8601 upper bound."),
      min_count: num("Minimum event count."),
    }),
  },
  {
    name: "telemetry.get_error_group",
    namespace: "telemetry",
    description: "Fetch a single error group by id, including message, count, and release SHA.",
    tags: ["telemetry", "error", "errors", "fingerprint", "spike", "logs"],
    inputSchema: obj({ error_id: str("Error group id.") }, ["error_id"]),
  },
  {
    name: "telemetry.query_metrics",
    namespace: "telemetry",
    description: "Query per-account product metrics such as api_requests, active_seats, and error_rate across prior_30d and last_30d windows.",
    tags: ["telemetry", "metric", "metrics", "usage", "drop", "latency", "account", "accounts", "health", "api_requests", "seats"],
    inputSchema: obj({
      account_slug: str("Account slug."),
      metric: { type: "string", enum: ["api_requests", "active_seats", "error_rate"], description: "Metric name." },
      window: { type: "string", enum: ["prior_30d", "last_30d"], description: "Aggregation window." },
    }),
  },
  {
    name: "telemetry.list_services",
    namespace: "telemetry",
    description: "List instrumented services with owner team and current error budget remaining.",
    tags: ["telemetry", "service", "services", "error", "budget"],
    inputSchema: obj({
      query: str("Optional service name substring."),
    }),
  },
  {
    name: "telemetry.list_alerts",
    namespace: "telemetry",
    description: "List firing or recently resolved alerts, including service, severity, and linked deploy SHA.",
    tags: ["telemetry", "alert", "alerts", "spike", "incident", "severity", "deploy", "firing"],
    inputSchema: obj({
      status: { type: "string", enum: ["firing", "resolved"], description: "Alert status." },
      service: str("Service name."),
      severity: { type: "string", enum: ["sev1", "sev2", "sev3"], description: "Severity." },
    }),
  },
  {
    name: "telemetry.get_trace",
    namespace: "telemetry",
    description: "Fetch a representative trace for an error fingerprint, including service hops and the release SHA.",
    tags: ["telemetry", "trace", "traces", "fingerprint", "latency", "logs", "error"],
    inputSchema: obj({
      fingerprint: str("Error fingerprint."),
      service: str("Service name."),
    }, ["fingerprint"]),
  },
];

if (TOOL_DEFINITIONS.length !== 32) {
  throw new Error(`Expected 32 tools, found ${TOOL_DEFINITIONS.length}`);
}
