import { DATASET } from "../data/dataset";
import type { ToolCallResult } from "../types";

type Args = Record<string, unknown>;

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function asBool(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function limitOf(args: Args, fallback: number): number {
  const n = asNumber(args.limit);
  if (!n || n < 1) return fallback;
  return Math.min(200, Math.floor(n));
}

function inWindow(iso: string, gte?: string, lte?: string): boolean {
  if (gte && iso < gte) return false;
  if (lte && iso > lte) return false;
  return true;
}

function ok(data: unknown): ToolCallResult {
  return { ok: true, data: structuredClone(data) };
}

function fail(error: string): ToolCallResult {
  return { ok: false, error };
}

const OPEN_STATES = new Set(["backlog", "todo", "in_progress"]);

const REVIEWS = DATASET.pulls.map((pr, i) => ({
  pull_number: pr.number,
  reviewer: ["mira-chen", "owen-park", "lena-ortiz", "sam-reed"][i % 4],
  state: pr.state === "closed" ? "approved" : pr.number % 2 === 0 ? "pending" : "changes_requested",
  submitted_at: pr.updated_at,
}));

const PROJECTS = [
  { id: "prj_ci", name: "CI hygiene", team: "ENG", status: "started", lead: "lena.ortiz", target: "2026-12-31" },
  { id: "prj_bill", name: "Billing reliability", team: "ENG", status: "started", lead: "mira.chen", target: "2027-01-15" },
  { id: "prj_sso", name: "Enterprise SSO", team: "ENG", status: "started", lead: "owen.park", target: "2026-12-30" },
  { id: "prj_cs", name: "Q4 save desk", team: "CS", status: "started", lead: "priya.n", target: "2026-12-31" },
];

const CHANNELS = [
  { name: "incidents", topic: "SEV tracking", members: 42 },
  { name: "cs-escalations", topic: "Refunds and churn risk", members: 18 },
  { name: "eng-oncall", topic: "Primary on-call", members: 11 },
  { name: "releases", topic: "Production deploys", members: 27 },
];

const USERS = [
  { id: "U1", name: "mira.chen", role: "engineer", tz: "America/Los_Angeles" },
  { id: "U2", name: "owen.park", role: "engineer", tz: "America/New_York" },
  { id: "U3", name: "lena.ortiz", role: "engineer", tz: "Europe/Berlin" },
  { id: "U4", name: "sam.reed", role: "engineer", tz: "America/Chicago" },
  { id: "U5", name: "priya.n", role: "csm", tz: "America/New_York" },
  { id: "U6", name: "jonah.k", role: "csm", tz: "Europe/London" },
  { id: "U7", name: "mei.l", role: "csm", tz: "Asia/Singapore" },
  { id: "U8", name: "oncall.bot", role: "bot", tz: "UTC" },
];

const SERVICES = [
  { name: "webhook-ingest", owner: "ENG", error_budget_remaining_pct: 12 },
  { name: "billing-worker", owner: "ENG", error_budget_remaining_pct: 61 },
  { name: "checkout-api", owner: "ENG", error_budget_remaining_pct: 74 },
  { name: "dashboard-web", owner: "ENG", error_budget_remaining_pct: 80 },
];

const ALERTS = [
  { id: "al_19", service: "webhook-ingest", severity: "sev2", status: "resolved", title: "HMAC verification spike", sha: "9f3c1a2", fired_at: "2026-12-18T14:33:00.000Z" },
  { id: "al_20", service: "billing-worker", severity: "sev3", status: "firing", title: "PDF render latency", sha: "44cd812", fired_at: "2026-12-20T08:11:00.000Z" },
  { id: "al_21", service: "dashboard-web", severity: "sev3", status: "firing", title: "SSO assertion failures", sha: "71cc441", fired_at: "2026-12-22T07:40:00.000Z" },
];

function matchQuery(text: string, query: string): boolean {
  const hay = text.toLowerCase();
  const terms = query.toLowerCase().split(/[^a-z0-9._-]+/).filter(Boolean);
  if (terms.length === 0) return true;
  const orMode = terms.some((t) => ["refund", "churn", "cancel", "hmac", "deploy", "or"].includes(t));
  const useful = terms.filter((t) => t !== "or");
  if (orMode) return useful.some((t) => hay.includes(t));
  return useful.every((t) => hay.includes(t));
}

export function executeTool(name: string, rawArgs: unknown): ToolCallResult {
  const args: Args = rawArgs && typeof rawArgs === "object" && !Array.isArray(rawArgs) ? (rawArgs as Args) : {};

  switch (name) {
    case "github.list_pull_requests": {
      const state = asString(args.state) ?? "open";
      const author = asString(args.author);
      const draft = asBool(args.draft);
      let rows = DATASET.pulls.filter((pr) => (state === "all" ? true : pr.state === state));
      if (author) rows = rows.filter((pr) => pr.user === author);
      if (draft !== undefined) rows = rows.filter((pr) => pr.draft === draft);
      return ok(rows.slice(0, limitOf(args, 30)));
    }
    case "github.get_pull_request": {
      const n = asNumber(args.pull_number);
      const pr = DATASET.pulls.find((p) => p.number === n);
      return pr ? ok(pr) : fail("pull request not found");
    }
    case "github.list_commits": {
      const sha = asString(args.sha);
      const author = asString(args.author);
      const pull = asNumber(args.pull_number);
      const since = asString(args.since);
      const until = asString(args.until);
      let rows = DATASET.commits.slice();
      if (sha) rows = rows.filter((c) => c.sha.startsWith(sha));
      if (author) rows = rows.filter((c) => c.author === author);
      if (pull) rows = rows.filter((c) => c.pull_number === pull);
      if (since || until) rows = rows.filter((c) => inWindow(c.date, since, until));
      return ok(rows.slice(0, limitOf(args, 30)));
    }
    case "github.get_commit": {
      const sha = asString(args.sha);
      const commit = DATASET.commits.find((c) => c.sha === sha || (sha ? c.sha.startsWith(sha) : false));
      return commit ? ok(commit) : fail("commit not found");
    }
    case "github.list_check_runs": {
      const pull = asNumber(args.pull_number);
      const sha = asString(args.sha);
      const conclusion = asString(args.conclusion);
      let rows = DATASET.checks.slice();
      if (pull) rows = rows.filter((c) => c.pull_number === pull);
      if (sha) rows = rows.filter((c) => c.sha === sha);
      if (conclusion) rows = rows.filter((c) => c.conclusion === conclusion);
      return ok(rows);
    }
    case "github.list_deployments": {
      const environment = asString(args.environment);
      const service = asString(args.service);
      const sha = asString(args.sha);
      const since = asString(args.since);
      const until = asString(args.until);
      let rows = DATASET.deployments.slice();
      if (environment) rows = rows.filter((d) => d.environment === environment);
      if (service) rows = rows.filter((d) => d.service === service);
      if (sha) rows = rows.filter((d) => d.sha === sha);
      if (since || until) rows = rows.filter((d) => inWindow(d.created_at, since, until));
      return ok(rows);
    }
    case "github.list_reviews": {
      const pull = asNumber(args.pull_number);
      const state = asString(args.state);
      let rows = REVIEWS.slice();
      if (pull) rows = rows.filter((r) => r.pull_number === pull);
      if (state) rows = rows.filter((r) => r.state === state);
      return ok(rows);
    }
    case "linear.list_issues": {
      const state = asString(args.state);
      const priority = asNumber(args.priority);
      const label = asString(args.label);
      const team = asString(args.team);
      const assignee = asString(args.assignee);
      const updatedBefore = asString(args.updated_before);
      let rows = DATASET.issues.slice();
      if (state === "open") rows = rows.filter((i) => OPEN_STATES.has(i.state));
      else if (state) rows = rows.filter((i) => i.state === state);
      if (priority) rows = rows.filter((i) => i.priority === priority);
      if (label) rows = rows.filter((i) => i.labels.includes(label));
      if (team) rows = rows.filter((i) => i.team === team);
      if (assignee) rows = rows.filter((i) => i.assignee === assignee);
      if (updatedBefore) rows = rows.filter((i) => i.updatedAt < updatedBefore);
      return ok(rows.slice(0, limitOf(args, 100)));
    }
    case "linear.get_issue": {
      const id = asString(args.issue_id);
      const issue = DATASET.issues.find((i) => i.id === id || i.identifier === id);
      return issue ? ok(issue) : fail("issue not found");
    }
    case "linear.search_issues": {
      const query = asString(args.query);
      if (!query) return fail("query is required");
      const rows = DATASET.issues.filter((i) => matchQuery(`${i.identifier} ${i.title} ${i.description} ${i.labels.join(" ")}`, query));
      return ok(rows.slice(0, limitOf(args, 25)));
    }
    case "linear.list_comments": {
      const id = asString(args.issue_id);
      if (!id) return fail("issue_id is required");
      const issue = DATASET.issues.find((i) => i.id === id || i.identifier === id);
      if (!issue) return fail("issue not found");
      return ok(DATASET.comments.filter((c) => c.issue === issue.identifier));
    }
    case "linear.list_projects": {
      const team = asString(args.team);
      const status = asString(args.status);
      let rows = PROJECTS.slice();
      if (team) rows = rows.filter((p) => p.team === team);
      if (status) rows = rows.filter((p) => p.status === status);
      return ok(rows);
    }
    case "linear.get_team": {
      const team = asString(args.team);
      if (team !== "ENG" && team !== "CS" && team !== "DES") return fail("team not found");
      const members = team === "CS" ? ["priya.n", "jonah.k", "mei.l"] : ["mira.chen", "owen.park", "lena.ortiz", "sam.reed"];
      return ok({
        key: team,
        members,
        open_issues: DATASET.issues.filter((i) => i.team === team && OPEN_STATES.has(i.state)).length,
      });
    }
    case "linear.list_labels": {
      const query = asString(args.query)?.toLowerCase();
      const labels = Array.from(new Set(DATASET.issues.flatMap((i) => i.labels))).sort();
      return ok(query ? labels.filter((l) => l.includes(query)) : labels);
    }
    case "stripe.list_customers": {
      const status = asString(args.status);
      const plan = asString(args.plan);
      let rows = DATASET.customers.slice();
      if (status) rows = rows.filter((c) => c.status === status);
      if (plan) rows = rows.filter((c) => c.plan === plan);
      return ok(rows.slice(0, limitOf(args, 100)));
    }
    case "stripe.get_customer": {
      const id = asString(args.customer_id);
      const customer = DATASET.customers.find((c) => c.id === id);
      return customer ? ok(customer) : fail("customer not found");
    }
    case "stripe.list_invoices": {
      const customer = asString(args.customer);
      const status = asString(args.status);
      const period = asString(args.period);
      let rows = DATASET.invoices.slice();
      if (customer) rows = rows.filter((i) => i.customer === customer);
      if (status) rows = rows.filter((i) => i.status === status);
      if (period) rows = rows.filter((i) => i.period === period);
      return ok(rows.slice(0, limitOf(args, 200)));
    }
    case "stripe.get_invoice": {
      const id = asString(args.invoice_id);
      const invoice = DATASET.invoices.find((i) => i.id === id);
      return invoice ? ok(invoice) : fail("invoice not found");
    }
    case "stripe.list_refunds": {
      const customer = asString(args.customer);
      const gte = asString(args.created_gte);
      const lte = asString(args.created_lte);
      let rows = DATASET.refunds.slice();
      if (customer) rows = rows.filter((r) => r.customer === customer);
      if (gte || lte) rows = rows.filter((r) => inWindow(r.created, gte, lte));
      return ok(rows.slice(0, limitOf(args, 100)));
    }
    case "stripe.list_subscriptions": {
      const customer = asString(args.customer);
      const status = asString(args.status);
      let rows = DATASET.subscriptions.slice();
      if (customer) rows = rows.filter((s) => s.customer === customer);
      if (status) rows = rows.filter((s) => s.status === status);
      return ok(rows);
    }
    case "stripe.list_charges": {
      const customer = asString(args.customer);
      const refunded = asBool(args.refunded);
      let rows = DATASET.invoices.map((inv) => ({
        id: inv.id.replace("in_", "ch_"),
        customer: inv.customer,
        amount_usd: inv.amount_due_usd,
        invoice: inv.id,
        refunded: DATASET.refunds.some((r) => r.invoice === inv.id),
        created: inv.created,
      }));
      if (customer) rows = rows.filter((c) => c.customer === customer);
      if (refunded !== undefined) rows = rows.filter((c) => c.refunded === refunded);
      return ok(rows.slice(0, limitOf(args, 100)));
    }
    case "slack.list_channels": {
      const query = asString(args.query)?.toLowerCase();
      return ok(query ? CHANNELS.filter((c) => c.name.includes(query)) : CHANNELS);
    }
    case "slack.search_messages": {
      const query = asString(args.query);
      if (!query) return fail("query is required");
      const channel = asString(args.channel);
      let rows = DATASET.slack.filter((m) => matchQuery(m.text, query));
      if (channel) rows = rows.filter((m) => m.channel === channel);
      return ok(rows.slice(0, limitOf(args, 50)));
    }
    case "slack.get_thread": {
      const channel = asString(args.channel);
      const thread = asString(args.thread_ts);
      if (!channel || !thread) return fail("channel and thread_ts are required");
      const rows = DATASET.slack.filter((m) => m.channel === channel && (m.ts === thread || m.thread_ts === thread));
      return rows.length ? ok(rows) : fail("thread not found");
    }
    case "slack.get_channel_history": {
      const channel = asString(args.channel);
      if (!channel) return fail("channel is required");
      const oldest = asString(args.oldest);
      const latest = asString(args.latest);
      let rows = DATASET.slack.filter((m) => m.channel === channel);
      if (oldest) rows = rows.filter((m) => m.ts >= oldest);
      if (latest) rows = rows.filter((m) => m.ts <= latest);
      return ok(rows.slice(0, limitOf(args, 50)));
    }
    case "slack.list_users": {
      const query = asString(args.query)?.toLowerCase();
      return ok(query ? USERS.filter((u) => u.name.includes(query)) : USERS);
    }
    case "telemetry.query_errors": {
      const service = asString(args.service);
      const fingerprint = asString(args.fingerprint);
      const sha = asString(args.release_sha);
      const since = asString(args.since);
      const until = asString(args.until);
      const min = asNumber(args.min_count);
      let rows = DATASET.errors.slice();
      if (service) rows = rows.filter((e) => e.service === service);
      if (fingerprint) rows = rows.filter((e) => e.fingerprint === fingerprint);
      if (sha) rows = rows.filter((e) => e.release_sha === sha);
      if (since) rows = rows.filter((e) => e.last_seen >= since);
      if (until) rows = rows.filter((e) => e.first_seen <= until);
      if (min) rows = rows.filter((e) => e.count >= min);
      return ok(rows);
    }
    case "telemetry.get_error_group": {
      const id = asString(args.error_id);
      const group = DATASET.errors.find((e) => e.id === id);
      return group ? ok(group) : fail("error group not found");
    }
    case "telemetry.query_metrics": {
      const slug = asString(args.account_slug);
      const metric = asString(args.metric);
      const window = asString(args.window);
      let rows = DATASET.metrics.slice();
      if (slug) rows = rows.filter((m) => m.account_slug === slug);
      if (metric) rows = rows.filter((m) => m.metric === metric);
      if (window) rows = rows.filter((m) => m.window === window);
      return ok(rows);
    }
    case "telemetry.list_services": {
      const query = asString(args.query)?.toLowerCase();
      return ok(query ? SERVICES.filter((s) => s.name.includes(query)) : SERVICES);
    }
    case "telemetry.list_alerts": {
      const status = asString(args.status);
      const service = asString(args.service);
      const severity = asString(args.severity);
      let rows = ALERTS.slice();
      if (status) rows = rows.filter((a) => a.status === status);
      if (service) rows = rows.filter((a) => a.service === service);
      if (severity) rows = rows.filter((a) => a.severity === severity);
      return ok(rows);
    }
    case "telemetry.get_trace": {
      const fingerprint = asString(args.fingerprint);
      const service = asString(args.service);
      const group = DATASET.errors.find((e) => e.fingerprint === fingerprint && (!service || e.service === service));
      if (!group) return fail("trace not found");
      return ok({
        trace_id: `tr_${group.id}`,
        fingerprint: group.fingerprint,
        service: group.service,
        release_sha: group.release_sha,
        spans: [
          { name: "ingress", duration_ms: 4 },
          { name: "verifySignature", duration_ms: 11, error: group.message },
          { name: "enqueue", duration_ms: 2 },
        ],
      });
    }
    default:
      return fail(`unknown tool: ${name}`);
  }
}

export function executeToolOrThrow(name: string, args: unknown): unknown {
  const result = executeTool(name, args);
  if (!result.ok) throw new Error(result.error);
  return result.data;
}
