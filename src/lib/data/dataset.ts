import { isoDaysAgo, mulberry32, pick } from "./rng";

export type StripeCustomer = {
  id: string;
  name: string;
  slug: string;
  email: string;
  plan: "growth" | "business" | "enterprise";
  mrr_usd: number;
  status: "active" | "past_due" | "canceled";
  created: string;
  usage_drop_pct: number;
};

export type StripeInvoice = {
  id: string;
  customer: string;
  amount_due_usd: number;
  status: "paid" | "open" | "past_due" | "uncollectible" | "void";
  created: string;
  period: string;
};

export type StripeRefund = {
  id: string;
  customer: string;
  amount_usd: number;
  reason: string;
  status: "succeeded" | "pending";
  created: string;
  invoice: string;
};

export type StripeSubscription = {
  id: string;
  customer: string;
  status: "active" | "past_due" | "canceled" | "unpaid";
  mrr_usd: number;
  current_period_end: string;
};

export type LinearIssue = {
  id: string;
  identifier: string;
  title: string;
  description: string;
  state: "backlog" | "todo" | "in_progress" | "done" | "canceled";
  priority: 1 | 2 | 3 | 4;
  labels: string[];
  assignee: string;
  team: string;
  createdAt: string;
  updatedAt: string;
  url: string;
};

export type LinearComment = {
  id: string;
  issue: string;
  body: string;
  author: string;
  createdAt: string;
};

export type GithubPull = {
  number: number;
  title: string;
  body: string;
  state: "open" | "closed";
  draft: boolean;
  user: string;
  created_at: string;
  updated_at: string;
  head_sha: string;
  base: string;
  linked_issue: string | null;
};

export type GithubCheck = {
  id: number;
  pull_number: number;
  name: string;
  status: "completed" | "in_progress" | "queued";
  conclusion: "success" | "failure" | "neutral" | "cancelled" | null;
  sha: string;
  completed_at: string | null;
};

export type GithubCommit = {
  sha: string;
  message: string;
  author: string;
  date: string;
  files: string[];
  pull_number: number | null;
};

export type GithubDeployment = {
  id: string;
  sha: string;
  environment: "production" | "staging";
  service: string;
  created_at: string;
  status: "success" | "failure";
  creator: string;
};

export type SlackMessage = {
  ts: string;
  channel: string;
  user: string;
  text: string;
  thread_ts: string | null;
  reply_count: number;
};

export type TelemetryError = {
  id: string;
  service: string;
  fingerprint: string;
  message: string;
  count: number;
  first_seen: string;
  last_seen: string;
  release_sha: string | null;
};

export type TelemetryMetricPoint = {
  account_slug: string;
  metric: "api_requests" | "active_seats" | "error_rate";
  window: "prior_30d" | "last_30d";
  value: number;
};

export type Dataset = {
  customers: StripeCustomer[];
  invoices: StripeInvoice[];
  refunds: StripeRefund[];
  subscriptions: StripeSubscription[];
  issues: LinearIssue[];
  comments: LinearComment[];
  pulls: GithubPull[];
  checks: GithubCheck[];
  commits: GithubCommit[];
  deployments: GithubDeployment[];
  slack: SlackMessage[];
  errors: TelemetryError[];
  metrics: TelemetryMetricPoint[];
};

const ACCOUNT_NAMES = [
  "Northwind Logistics",
  "Helios Analytics",
  "Brightline Health",
  "Cobalt Freight",
  "Meridian Payments",
  "Atlas Retail Group",
  "Pinnacle Robotics",
  "Sable Cloudworks",
  "Ironleaf Security",
  "Vesper Bio",
  "Quillstack",
  "Harborline Insurance",
  "Nimbus Cartography",
  "Lumenforge",
  "Oak Circuit",
  "Fieldnote CRM",
  "Copperline Telecom",
  "Starboard Legal",
  "Driftwood Analytics",
  "Marble Arch Systems",
  "Pebble Pine",
  "Northstar Clinics",
  "Glassharbor",
  "Rivermark",
  "Saffron Ledger",
  "Bluepeak Robotics",
  "Cinderwell",
  "Hearthside Health",
  "Polarlane",
  "Westbridge Capital",
  "Alloy Oak",
  "Trueline Freight",
  "Moonharbor",
  "Keystone Civic",
  "Ambergrid",
  "Softvale",
  "Ridgeway Dental",
  "Paperkite",
  "Elm Volt",
  "Crosscurrent",
  "Fairharbor",
  "Nightjar Labs",
  "Broadleaf ERP",
  "Silverwake",
  "Tandem Forge",
  "Clearpath Mobility",
  "Redcedar Clinics",
  "Summit Parcel",
];

function slugify(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function pad(n: number, width: number): string {
  return String(n).padStart(width, "0");
}

function buildDataset(): Dataset {
  const rng = mulberry32(20261225);
  const customers: StripeCustomer[] = ACCOUNT_NAMES.map((name, i) => {
    const slug = slugify(name);
    const plan = i < 12 ? "enterprise" : i < 28 ? "business" : "growth";
    const mrr = plan === "enterprise" ? 4200 + i * 180 : plan === "business" ? 980 + i * 40 : 240 + i * 12;
    const usageDrop = [38, 44, 12, 51, 29, 8, 33, 6, 47, 18][i] ?? Math.round(rng() * 22);
    const status: StripeCustomer["status"] =
      i === 3 || i === 8 || i === 21 ? "past_due" : i === 45 ? "canceled" : "active";
    return {
      id: `cus_${pad(i + 1, 4)}`,
      name,
      slug,
      email: `billing@${slug}.example`,
      plan,
      mrr_usd: mrr,
      status,
      created: isoDaysAgo(400 - i * 3, 9),
      usage_drop_pct: usageDrop,
    };
  });

  const invoices: StripeInvoice[] = [];
  const subscriptions: StripeSubscription[] = [];
  customers.forEach((c, i) => {
    subscriptions.push({
      id: `sub_${pad(i + 1, 4)}`,
      customer: c.id,
      status: c.status === "canceled" ? "canceled" : c.status === "past_due" ? "past_due" : "active",
      mrr_usd: c.mrr_usd,
      current_period_end: isoDaysAgo(-12, 0),
    });
    for (let m = 0; m < 3; m++) {
      const pastDue = c.status === "past_due" && m === 0;
      invoices.push({
        id: `in_${pad(i * 3 + m + 1, 4)}`,
        customer: c.id,
        amount_due_usd: c.mrr_usd,
        status: pastDue ? "past_due" : m === 0 && i === 45 ? "uncollectible" : "paid",
        created: isoDaysAgo(8 + m * 30, 10),
        period: m === 0 ? "2026-12" : m === 1 ? "2026-11" : "2026-10",
      });
    }
  });

  const refunds: StripeRefund[] = [
    { id: "re_0001", customer: "cus_0001", amount_usd: 12400, reason: "requested_by_customer", status: "succeeded", created: "2026-10-14T16:20:00.000Z", invoice: "in_0002" },
    { id: "re_0002", customer: "cus_0002", amount_usd: 8200, reason: "duplicate", status: "succeeded", created: "2026-11-02T11:04:00.000Z", invoice: "in_0005" },
    { id: "re_0003", customer: "cus_0003", amount_usd: 21000, reason: "requested_by_customer", status: "succeeded", created: "2026-11-19T09:41:00.000Z", invoice: "in_0008" },
    { id: "re_0004", customer: "cus_0004", amount_usd: 6750, reason: "fraudulent", status: "succeeded", created: "2026-12-03T18:12:00.000Z", invoice: "in_0010" },
    { id: "re_0005", customer: "cus_0005", amount_usd: 15300, reason: "requested_by_customer", status: "succeeded", created: "2026-12-11T13:55:00.000Z", invoice: "in_0014" },
    { id: "re_0006", customer: "cus_0006", amount_usd: 4100, reason: "requested_by_customer", status: "succeeded", created: "2026-12-18T08:22:00.000Z", invoice: "in_0017" },
    { id: "re_0007", customer: "cus_0007", amount_usd: 9800, reason: "requested_by_customer", status: "succeeded", created: "2026-10-28T15:10:00.000Z", invoice: "in_0020" },
    { id: "re_0008", customer: "cus_0012", amount_usd: 1900, reason: "duplicate", status: "succeeded", created: "2026-09-12T10:00:00.000Z", invoice: "in_0035" },
  ];

  const issues: LinearIssue[] = [
    { id: "iss_441", identifier: "LIN-441", title: "Invoice PDF export times out for Northwind Logistics", description: "Account northwind-logistics cannot download Q3 invoices. Blocking renewal conversation.", state: "in_progress", priority: 2, labels: ["northwind-logistics", "billing", "bug"], assignee: "mira.chen", team: "ENG", createdAt: isoDaysAgo(21, 9), updatedAt: isoDaysAgo(2, 14), url: "https://linear.example/LIN-441" },
    { id: "iss_502", identifier: "LIN-502", title: "SSO assertion failures for Helios Analytics", description: "helios-analytics users bounced from Okta since Tuesday. Priority high.", state: "todo", priority: 2, labels: ["helios-analytics", "auth", "bug"], assignee: "owen.park", team: "ENG", createdAt: isoDaysAgo(9, 11), updatedAt: isoDaysAgo(1, 16), url: "https://linear.example/LIN-502" },
    { id: "iss_388", identifier: "LIN-388", title: "Webhook retries dropping Cobalt Freight events", description: "cobalt-freight missed 1.8k shipment events after the retry patch.", state: "in_progress", priority: 1, labels: ["cobalt-freight", "webhooks", "bug"], assignee: "lena.ortiz", team: "ENG", createdAt: isoDaysAgo(16, 8), updatedAt: isoDaysAgo(3, 10), url: "https://linear.example/LIN-388" },
    { id: "iss_519", identifier: "LIN-519", title: "Meridian Payments ledger drift on partial captures", description: "meridian-payments finance team reports 0.4% capture mismatch.", state: "todo", priority: 2, labels: ["meridian-payments", "ledger", "bug"], assignee: "mira.chen", team: "ENG", createdAt: isoDaysAgo(6, 13), updatedAt: isoDaysAgo(1, 9), url: "https://linear.example/LIN-519" },
    { id: "iss_276", identifier: "LIN-276", title: "Atlas Retail Group dashboard empty state copy", description: "atlas-retail-group asked for friendlier empty states.", state: "done", priority: 4, labels: ["atlas-retail-group", "ux"], assignee: "sam.reed", team: "DES", createdAt: isoDaysAgo(40, 10), updatedAt: isoDaysAgo(18, 10), url: "https://linear.example/LIN-276" },
    { id: "iss_333", identifier: "LIN-333", title: "Pinnacle Robotics seat provisioning delay", description: "pinnacle-robotics seats take 20 minutes to appear.", state: "in_progress", priority: 3, labels: ["pinnacle-robotics", "provisioning"], assignee: "owen.park", team: "ENG", createdAt: isoDaysAgo(11, 12), updatedAt: isoDaysAgo(4, 12), url: "https://linear.example/LIN-333" },
    { id: "iss_610", identifier: "LIN-610", title: "Brightline Health audit log export missing actor IDs", description: "brightline-health compliance asked for actor IDs. Medium priority.", state: "todo", priority: 3, labels: ["brightline-health", "compliance"], assignee: "sam.reed", team: "ENG", createdAt: isoDaysAgo(5, 15), updatedAt: isoDaysAgo(2, 15), url: "https://linear.example/LIN-610" },
    { id: "iss_120", identifier: "LIN-120", title: "Stale: GitHub check annotations truncated", description: "PR annotations cut off at 200 chars. Linked from open PRs.", state: "in_progress", priority: 2, labels: ["platform", "ci"], assignee: "lena.ortiz", team: "ENG", createdAt: isoDaysAgo(48, 9), updatedAt: isoDaysAgo(27, 9), url: "https://linear.example/LIN-120" },
    { id: "iss_121", identifier: "LIN-121", title: "Stale: flaky checkout-api contract tests", description: "Contract tests flake on Node 22. Blocking merge queue.", state: "todo", priority: 2, labels: ["platform", "ci"], assignee: "owen.park", team: "ENG", createdAt: isoDaysAgo(36, 11), updatedAt: isoDaysAgo(22, 11), url: "https://linear.example/LIN-121" },
    { id: "iss_122", identifier: "LIN-122", title: "Stale: billing-worker memory leak under retry storms", description: "RSS climbs past 1.8GB after webhook retries.", state: "in_progress", priority: 1, labels: ["platform", "reliability"], assignee: "mira.chen", team: "ENG", createdAt: isoDaysAgo(31, 8), updatedAt: isoDaysAgo(19, 8), url: "https://linear.example/LIN-122" },
    { id: "iss_210", identifier: "LIN-210", title: "Fresh: add deploy markers to telemetry UI", description: "Show GitHub deploys on error charts.", state: "in_progress", priority: 3, labels: ["platform", "telemetry"], assignee: "sam.reed", team: "ENG", createdAt: isoDaysAgo(4, 10), updatedAt: isoDaysAgo(1, 10), url: "https://linear.example/LIN-210" },
    { id: "iss_701", identifier: "LIN-701", title: "HMAC verification failed on webhook-ingest", description: "Incident follow-up for the Dec 18 production deploy.", state: "in_progress", priority: 1, labels: ["incident", "webhooks"], assignee: "lena.ortiz", team: "ENG", createdAt: "2026-12-18T15:02:00.000Z", updatedAt: isoDaysAgo(1, 18), url: "https://linear.example/LIN-701" },
  ];

  const extraIssueTitles = [
    "Rate limit headers missing on public API",
    "CSV import rejects UTF-8 BOM",
    "Slack alert routing skips PagerDuty",
    "Search index lag after bulk reindex",
    "Admin impersonation audit gap",
    "Usage meter off-by-one on leap seconds",
    "Dark mode contrast on invoice table",
    "OAuth refresh race on mobile clients",
    "SAML clock skew rejects valid assertions",
    "Background job dashboard pagination",
    "Customer portal tax ID validation",
    "Canary deploy health check too aggressive",
  ];
  extraIssueTitles.forEach((title, i) => {
    const acct = customers[(i * 3 + 10) % customers.length]!;
    const stale = i < 4;
    issues.push({
      id: `iss_${800 + i}`,
      identifier: `LIN-${800 + i}`,
      title,
      description: `${acct.slug} reported: ${title.toLowerCase()}.`,
      state: i % 5 === 0 ? "done" : i % 2 === 0 ? "todo" : "in_progress",
      priority: ((i % 4) + 1) as 1 | 2 | 3 | 4,
      labels: [acct.slug, "support"],
      assignee: pick(rng, ["mira.chen", "owen.park", "lena.ortiz", "sam.reed"]),
      team: "ENG",
      createdAt: isoDaysAgo(20 + i, 9),
      updatedAt: stale ? isoDaysAgo(20 + i, 9) : isoDaysAgo(i % 6, 11),
      url: `https://linear.example/LIN-${800 + i}`,
    });
  });

  customers.forEach((c, i) => {
    if (i < 8) return;
    const openCount = c.usage_drop_pct > 30 || c.status === "past_due" ? 2 : i % 4 === 0 ? 1 : 0;
    for (let k = 0; k < openCount; k++) {
      const n = 900 + i * 3 + k;
      issues.push({
        id: `iss_${n}`,
        identifier: `LIN-${n}`,
        title: `${c.name}: ${k === 0 ? "elevated error budget burn" : "billing contact bounce"}`,
        description: `Open support ticket for ${c.slug}.`,
        state: "todo",
        priority: c.usage_drop_pct > 40 || c.status === "past_due" ? 2 : 3,
        labels: [c.slug, "account-health"],
        assignee: pick(rng, ["mira.chen", "owen.park", "lena.ortiz"]),
        team: "CS",
        createdAt: isoDaysAgo(10 + k, 10),
        updatedAt: isoDaysAgo(2 + k, 10),
        url: `https://linear.example/LIN-${n}`,
      });
    }
  });

  const comments: LinearComment[] = issues.slice(0, 18).map((issue, i) => ({
    id: `cmt_${pad(i + 1, 3)}`,
    issue: issue.identifier,
    body: `Update on ${issue.identifier}: still reproducing in staging. Customer success pinged.`,
    author: issue.assignee,
    createdAt: issue.updatedAt,
  }));

  const pulls: GithubPull[] = [
    { number: 1842, title: "LIN-120: restore full CI annotation payloads", body: "Fixes truncated annotations. Linked LIN-120.", state: "open", draft: false, user: "lena-ortiz", created_at: isoDaysAgo(26, 9), updated_at: isoDaysAgo(18, 9), head_sha: "a11ce01", base: "main", linked_issue: "LIN-120" },
    { number: 1855, title: "LIN-121: deflake checkout-api contract tests", body: "Retry harness for LIN-121.", state: "open", draft: false, user: "owen-park", created_at: isoDaysAgo(20, 10), updated_at: isoDaysAgo(16, 10), head_sha: "b22df12", base: "main", linked_issue: "LIN-121" },
    { number: 1860, title: "LIN-122: cap billing-worker retry concurrency", body: "Stops the leak tracked in LIN-122.", state: "open", draft: false, user: "mira-chen", created_at: isoDaysAgo(17, 11), updated_at: isoDaysAgo(15, 11), head_sha: "c33e023", base: "main", linked_issue: "LIN-122" },
    { number: 1871, title: "LIN-210: overlay deploy markers on error charts", body: "Fresh work for LIN-210.", state: "open", draft: false, user: "sam-reed", created_at: isoDaysAgo(3, 12), updated_at: isoDaysAgo(1, 12), head_sha: "d44f134", base: "main", linked_issue: "LIN-210" },
    { number: 1874, title: "LIN-441: stream invoice PDFs instead of buffering", body: "Northwind export timeout. LIN-441.", state: "open", draft: false, user: "mira-chen", created_at: isoDaysAgo(5, 13), updated_at: isoDaysAgo(1, 13), head_sha: "e55a245", base: "main", linked_issue: "LIN-441" },
    { number: 1878, title: "chore: bump eslint config", body: "No linked issue.", state: "open", draft: true, user: "owen-park", created_at: isoDaysAgo(2, 14), updated_at: isoDaysAgo(2, 14), head_sha: "f66b356", base: "main", linked_issue: null },
    { number: 1881, title: "LIN-502: tolerate Okta clock skew of 90s", body: "Helios SSO. LIN-502.", state: "open", draft: false, user: "owen-park", created_at: isoDaysAgo(2, 15), updated_at: isoDaysAgo(0, 15), head_sha: "077c467", base: "main", linked_issue: "LIN-502" },
    { number: 1810, title: "LIN-388: webhook retry jitter", body: "Merged retry patch that later caused the incident.", state: "closed", draft: false, user: "lena-ortiz", created_at: "2026-12-16T10:00:00.000Z", updated_at: "2026-12-18T13:40:00.000Z", head_sha: "9f3c1a2", base: "main", linked_issue: "LIN-388" },
    { number: 1794, title: "docs: runbook for webhook-ingest", body: "Merged docs.", state: "closed", draft: false, user: "sam-reed", created_at: isoDaysAgo(30, 9), updated_at: isoDaysAgo(28, 9), head_sha: "11aa902", base: "main", linked_issue: null },
  ];

  const checks: GithubCheck[] = [];
  let checkId = 1;
  pulls.forEach((pr) => {
    const failing = [1842, 1855, 1860].includes(pr.number);
    const names = ["build", "test", "lint"];
    names.forEach((name, idx) => {
      const failThis = failing && name === "test";
      checks.push({
        id: checkId++,
        pull_number: pr.number,
        name,
        status: "completed",
        conclusion: failThis ? "failure" : "success",
        sha: pr.head_sha,
        completed_at: pr.updated_at,
      });
      void idx;
    });
  });

  const commits: GithubCommit[] = [
    { sha: "9f3c1a2", message: "fix: retry webhook signatures with timing-safe compare", author: "lena-ortiz", date: "2026-12-18T13:38:00.000Z", files: ["services/webhook-ingest/verify.ts", "services/webhook-ingest/retry.ts"], pull_number: 1810 },
    { sha: "88ab210", message: "chore: rotate staging webhook secrets", author: "owen-park", date: "2026-12-17T18:02:00.000Z", files: ["infra/secrets/staging.yaml"], pull_number: null },
    { sha: "71cc441", message: "feat: deploy markers in telemetry API", author: "sam-reed", date: "2026-12-21T11:20:00.000Z", files: ["apps/dashboard/markers.ts"], pull_number: 1871 },
    { sha: "a11ce01", message: "fix: stop truncating check annotations", author: "lena-ortiz", date: isoDaysAgo(18, 9), files: ["packages/ci/annotations.ts"], pull_number: 1842 },
    { sha: "b22df12", message: "test: isolate checkout contract fixtures", author: "owen-park", date: isoDaysAgo(16, 10), files: ["services/checkout-api/contract.test.ts"], pull_number: 1855 },
    { sha: "c33e023", message: "fix: bound billing-worker retry fanout", author: "mira-chen", date: isoDaysAgo(15, 11), files: ["services/billing-worker/retries.ts"], pull_number: 1860 },
    { sha: "55de901", message: "release: 2026.12.17 production cut", author: "release-bot", date: "2026-12-17T16:00:00.000Z", files: ["CHANGELOG.md"], pull_number: null },
    { sha: "44cd812", message: "fix: invoice renderer memory cap", author: "mira-chen", date: "2026-12-12T09:14:00.000Z", files: ["services/billing-worker/pdf.ts"], pull_number: null },
  ];

  const deployments: GithubDeployment[] = [
    { id: "dep_1038", sha: "44cd812", environment: "production", service: "billing-worker", created_at: "2026-12-12T10:02:00.000Z", status: "success", creator: "release-bot" },
    { id: "dep_1040", sha: "55de901", environment: "production", service: "webhook-ingest", created_at: "2026-12-17T16:18:00.000Z", status: "success", creator: "release-bot" },
    { id: "dep_1041", sha: "88ab210", environment: "staging", service: "webhook-ingest", created_at: "2026-12-17T18:20:00.000Z", status: "success", creator: "owen-park" },
    { id: "dep_1042", sha: "9f3c1a2", environment: "production", service: "webhook-ingest", created_at: "2026-12-18T14:22:00.000Z", status: "success", creator: "release-bot" },
    { id: "dep_1043", sha: "71cc441", environment: "staging", service: "dashboard-web", created_at: "2026-12-21T12:01:00.000Z", status: "success", creator: "sam-reed" },
    { id: "dep_1044", sha: "e55a245", environment: "staging", service: "billing-worker", created_at: isoDaysAgo(1, 14), status: "success", creator: "mira-chen" },
  ];

  const slack: SlackMessage[] = [
    { ts: "1734180000.000100", channel: "cs-escalations", user: "priya.n", text: "Northwind Logistics asked for a refund after invoice PDFs kept timing out. Renewal is at risk.", thread_ts: "1734180000.000100", reply_count: 3 },
    { ts: "1734180100.000200", channel: "cs-escalations", user: "jonah.k", text: "Helios Analytics mentioned churn if SSO is not fixed this week. Refund already posted.", thread_ts: "1734180100.000200", reply_count: 2 },
    { ts: "1734180200.000300", channel: "cs-escalations", user: "priya.n", text: "Cobalt Freight finance confirmed the refund and wants a webhook RCA before they cancel remaining seats.", thread_ts: "1734180200.000300", reply_count: 4 },
    { ts: "1734180300.000400", channel: "cs-escalations", user: "mei.l", text: "Meridian Payments refund posted. Ledger drift ticket still open — they hinted at churn.", thread_ts: "1734180300.000400", reply_count: 2 },
    { ts: "1734180400.000500", channel: "cs-escalations", user: "jonah.k", text: "Atlas Retail Group refund was a one-off duplicate charge, no churn language.", thread_ts: null, reply_count: 0 },
    { ts: "1734180500.000600", channel: "cs-escalations", user: "mei.l", text: "Brightline Health refund processed. They are staying; only asked for a credit memo.", thread_ts: null, reply_count: 0 },
    { ts: "1734531720.000700", channel: "incidents", user: "oncall.bot", text: "SEV-2: webhook-ingest HMAC verification failed spike starting 14:31 UTC. Error budget burning.", thread_ts: "1734531720.000700", reply_count: 5 },
    { ts: "1734531900.000710", channel: "incidents", user: "lena.ortiz", text: "Correlates with production deploy dep_1042 at 14:22 UTC, commit 9f3c1a2.", thread_ts: "1734531720.000700", reply_count: 0 },
    { ts: "1734532100.000720", channel: "incidents", user: "owen.park", text: "Rollback candidate is 55de901 from dep_1040. Staging did not catch timingSafeEqual length mismatch.", thread_ts: "1734531720.000700", reply_count: 0 },
    { ts: "1734532400.000730", channel: "incidents", user: "mira.chen", text: "LIN-701 opened. Customer impact concentrated on Cobalt Freight retries.", thread_ts: "1734531720.000700", reply_count: 0 },
    { ts: "1734100000.000800", channel: "eng-oncall", user: "owen.park", text: "PR 1855 still red on contract tests. LIN-121 has not moved in three weeks.", thread_ts: null, reply_count: 0 },
    { ts: "1734101000.000810", channel: "eng-oncall", user: "lena.ortiz", text: "PR 1842 failing test job; LIN-120 is stale.", thread_ts: null, reply_count: 0 },
  ];

  const errors: TelemetryError[] = [
    { id: "err_hmac", service: "webhook-ingest", fingerprint: "hmac_verification_failed", message: "HMAC verification failed: timingSafeEqual input length mismatch", count: 1864, first_seen: "2026-12-18T14:31:12.000Z", last_seen: "2026-12-18T18:04:44.000Z", release_sha: "9f3c1a2" },
    { id: "err_hmac_base", service: "webhook-ingest", fingerprint: "hmac_verification_failed_baseline", message: "HMAC verification failed: signature mismatch", count: 11, first_seen: "2026-12-17T01:10:00.000Z", last_seen: "2026-12-18T13:50:00.000Z", release_sha: "55de901" },
    { id: "err_pdf", service: "billing-worker", fingerprint: "invoice_pdf_timeout", message: "Invoice PDF render exceeded 30s", count: 74, first_seen: isoDaysAgo(20, 8), last_seen: isoDaysAgo(1, 19), release_sha: "44cd812" },
    { id: "err_sso", service: "dashboard-web", fingerprint: "sso_assertion_invalid", message: "SAML assertion rejected: clock skew", count: 129, first_seen: isoDaysAgo(8, 7), last_seen: isoDaysAgo(0, 9), release_sha: "71cc441" },
    { id: "err_checkout", service: "checkout-api", fingerprint: "contract_fixture_race", message: "Contract fixture lock timeout", count: 22, first_seen: isoDaysAgo(14, 6), last_seen: isoDaysAgo(2, 6), release_sha: "b22df12" },
    { id: "err_retry", service: "billing-worker", fingerprint: "retry_storm_rss", message: "Worker RSS exceeded 1800MB during retry storm", count: 9, first_seen: isoDaysAgo(12, 4), last_seen: isoDaysAgo(3, 4), release_sha: "c33e023" },
  ];

  const metrics: TelemetryMetricPoint[] = [];
  customers.forEach((c) => {
    const prior = 10000 + c.mrr_usd * 3;
    const last = Math.round(prior * (1 - c.usage_drop_pct / 100));
    metrics.push({ account_slug: c.slug, metric: "api_requests", window: "prior_30d", value: prior });
    metrics.push({ account_slug: c.slug, metric: "api_requests", window: "last_30d", value: last });
    metrics.push({ account_slug: c.slug, metric: "active_seats", window: "prior_30d", value: 20 + Math.round(c.mrr_usd / 200) });
    metrics.push({ account_slug: c.slug, metric: "active_seats", window: "last_30d", value: Math.max(4, 20 + Math.round(c.mrr_usd / 200) - Math.round(c.usage_drop_pct / 8)) });
    metrics.push({ account_slug: c.slug, metric: "error_rate", window: "last_30d", value: Number((0.4 + c.usage_drop_pct / 40).toFixed(2)) });
  });

  return {
    customers,
    invoices,
    refunds,
    subscriptions,
    issues,
    comments,
    pulls,
    checks,
    commits,
    deployments,
    slack,
    errors,
    metrics,
  };
}

export const DATASET: Dataset = buildDataset();

export { DATASET_NOW } from "./rng";
export const STALE_BEFORE = "2026-12-11T00:00:00.000Z";
export const Q4_START = "2026-10-01T00:00:00.000Z";
export const Q4_END = "2026-12-31T23:59:59.999Z";
export const INCIDENT_WINDOW_START = "2026-12-17T00:00:00.000Z";
export const INCIDENT_WINDOW_END = "2026-12-19T00:00:00.000Z";
