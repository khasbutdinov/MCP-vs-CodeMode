import type { ScenarioId } from "../types";

export const CODE_MODE_SCRIPTS: Record<ScenarioId, string> = {
  "q4-churn-refund-audit": `const Q4_START = "2026-10-01T00:00:00.000Z";
const Q4_END = "2026-12-31T23:59:59.999Z";

const refunds = await stripe.list_refunds({ created_gte: Q4_START, created_lte: Q4_END, limit: 100 });
const customers = await stripe.list_customers({ limit: 100 });
const issues = await linear.list_issues({ state: "open", limit: 200 });
const slackHits = await slack.search_messages({ query: "refund churn cancel", limit: 50 });

const customersById = Object.fromEntries(customers.map((c) => [c.id, c]));
const refundedIds = [...new Set(refunds.map((r) => r.customer))];

const accounts = refundedIds.map((id) => {
  const customer = customersById[id];
  const refundTotal = refunds.filter((r) => r.customer === id).reduce((sum, r) => sum + r.amount_usd, 0);
  const openHighBugs = issues
    .filter((issue) => issue.labels.includes(customer.slug) && (issue.priority === 1 || issue.priority === 2))
    .map((issue) => ({ identifier: issue.identifier, title: issue.title, priority: issue.priority, state: issue.state }));
  const slackMentions = slackHits
    .filter((msg) => msg.text.toLowerCase().includes(customer.name.toLowerCase()))
    .map((msg) => ({ channel: msg.channel, text: msg.text, thread_ts: msg.thread_ts || msg.ts }));
  return {
    customerId: customer.id,
    name: customer.name,
    slug: customer.slug,
    mrrUsd: customer.mrr_usd,
    arrUsd: customer.mrr_usd * 12,
    refundTotalUsd: refundTotal,
    openHighBugs,
    slackMentions,
    atRisk: openHighBugs.length > 0,
  };
}).sort((a, b) => a.name.localeCompare(b.name));

const atRisk = accounts.filter((a) => a.atRisk);
const revenueAtRiskUsd = atRisk.reduce((sum, a) => sum + a.arrUsd, 0);

console.log("refunded", accounts.length, "atRisk", atRisk.length, "arr", revenueAtRiskUsd);

return {
  scenario: "q4-churn-refund-audit",
  refundedAccountCount: accounts.length,
  atRiskAccountCount: atRisk.length,
  revenueAtRiskUsd,
  accounts,
  summary: atRisk.length + " of " + accounts.length + " Q4 refunded accounts still have open high-priority bugs, putting $" + revenueAtRiskUsd.toLocaleString("en-US") + " ARR at risk.",
};`,

  "pr-velocity-stale-triage": `const STALE_BEFORE = "2026-12-11T00:00:00.000Z";

const pulls = await github.list_pull_requests({ state: "open", limit: 30 });
const issues = await linear.list_issues({ state: "open", limit: 200 });
const checks = await github.list_check_runs({});

const issuesById = Object.fromEntries(issues.map((issue) => [issue.identifier, issue]));
const staleIssues = issues.filter((issue) => issue.updatedAt < STALE_BEFORE);

const rows = [];
for (const pr of pulls) {
  const prChecks = checks.filter((check) => check.pull_number === pr.number);
  const failing = prChecks.filter((check) => check.conclusion === "failure");
  const linked = pr.linked_issue ? issuesById[pr.linked_issue] : null;
  const staleLinked = Boolean(linked && linked.updatedAt < STALE_BEFORE);
  rows.push({
    number: pr.number,
    title: pr.title,
    failingChecks: failing.map((check) => check.name),
    linkedIssue: pr.linked_issue,
    linkedIssueUpdatedAt: linked ? linked.updatedAt : null,
    staleLinked,
    flagged: failing.length > 0 && staleLinked,
  });
}

const flagged = rows.filter((row) => row.flagged);
console.log("open", pulls.length, "flagged", flagged.length, "staleIssues", staleIssues.length);

return {
  scenario: "pr-velocity-stale-triage",
  openPrCount: pulls.length,
  failingCiCount: rows.filter((row) => row.failingChecks.length > 0).length,
  staleIssueCount: staleIssues.length,
  flagged,
  summary: flagged.length + " open PRs are failing CI and still linked to stale Linear issues.",
};`,

  "incident-root-cause": `const errors = await telemetry.query_errors({
  since: "2026-12-17T00:00:00.000Z",
  until: "2026-12-19T00:00:00.000Z",
});
const deployments = await github.list_deployments({ environment: "production" });
const slackHits = await slack.search_messages({ query: "HMAC deploy dep_1042", channel: "incidents", limit: 20 });

const spike = errors.slice().sort((a, b) => b.count - a.count)[0];
const prodDeploys = deployments
  .filter((d) => d.service === spike.service && d.created_at <= spike.first_seen)
  .sort((a, b) => a.created_at.localeCompare(b.created_at));
const culpritDeploy = prodDeploys[prodDeploys.length - 1];
const commit = await github.get_commit({ sha: culpritDeploy.sha });

const threadParent = slackHits.find((msg) => msg.thread_ts && msg.reply_count > 0) || slackHits[0];
const thread = threadParent
  ? await slack.get_thread({ channel: "incidents", thread_ts: threadParent.thread_ts || threadParent.ts })
  : [];

console.log("spike", spike.fingerprint, "deploy", culpritDeploy.id, "sha", commit.sha);

return {
  scenario: "incident-root-cause",
  spike: {
    errorId: spike.id,
    service: spike.service,
    fingerprint: spike.fingerprint,
    message: spike.message,
    count: spike.count,
    firstSeen: spike.first_seen,
  },
  culpritDeploy: {
    id: culpritDeploy.id,
    sha: culpritDeploy.sha,
    service: culpritDeploy.service,
    createdAt: culpritDeploy.created_at,
  },
  culpritCommit: {
    sha: commit.sha,
    message: commit.message,
    author: commit.author,
    files: commit.files,
    pullNumber: commit.pull_number,
  },
  slackThread: thread.map((msg) => ({ user: msg.user, text: msg.text, ts: msg.ts })),
  summary: "Error spike " + spike.fingerprint + " started at " + spike.first_seen + " after deploy " + culpritDeploy.id + " of commit " + commit.sha + ".",
};`,

  "enterprise-health-scoring": `const customers = await stripe.list_customers({ limit: 100 });
const invoices = await stripe.list_invoices({ limit: 200 });
const subscriptions = await stripe.list_subscriptions({});
const issues = await linear.list_issues({ state: "open", limit: 200 });
const usage = await telemetry.query_metrics({ metric: "api_requests" });

function usageDrop(slug) {
  const prior = usage.find((row) => row.account_slug === slug && row.window === "prior_30d");
  const last = usage.find((row) => row.account_slug === slug && row.window === "last_30d");
  if (!prior || !last || prior.value === 0) return 0;
  return Math.round(((prior.value - last.value) / prior.value) * 100);
}

const ranked = customers.map((customer) => {
  const drop = usageDrop(customer.slug);
  const pastDueInvoices = invoices.filter((inv) => inv.customer === customer.id && inv.status === "past_due");
  const sub = subscriptions.find((row) => row.customer === customer.id);
  const openTickets = issues.filter((issue) => issue.labels.includes(customer.slug));
  const urgent = openTickets.filter((issue) => issue.priority === 1);
  const high = openTickets.filter((issue) => issue.priority === 2);
  let score = 0;
  const factors = [];
  if (drop >= 30) { score += 35; factors.push("usage drop " + drop + "%"); }
  else if (drop >= 15) { score += 20; factors.push("usage drop " + drop + "%"); }
  if (pastDueInvoices.length || customer.status === "past_due" || (sub && sub.status === "past_due")) {
    score += 25;
    factors.push("past-due billing");
  }
  if (urgent.length) { score += 20; factors.push(urgent.length + " urgent ticket(s)"); }
  if (high.length) { score += 12; factors.push(high.length + " high-priority ticket(s)"); }
  score += Math.min(12, openTickets.length * 3);
  if (openTickets.length) factors.push(openTickets.length + " open ticket(s)");
  return {
    customerId: customer.id,
    name: customer.name,
    slug: customer.slug,
    plan: customer.plan,
    mrrUsd: customer.mrr_usd,
    usageDropPct: drop,
    pastDueInvoiceCount: pastDueInvoices.length,
    openTicketCount: openTickets.length,
    score,
    factors,
  };
}).sort((a, b) => b.score - a.score || b.mrrUsd - a.mrrUsd);

const top = ranked.slice(0, 10);
console.log("scored", ranked.length, "top", top[0] && top[0].name, top[0] && top[0].score);

return {
  scenario: "enterprise-health-scoring",
  accountCount: customers.length,
  ranked: top,
  summary: "Scored " + customers.length + " accounts. Highest risk: " + top[0].name + " (" + top[0].score + ").",
};`,
};

export function getDefaultScript(id: ScenarioId): string {
  return CODE_MODE_SCRIPTS[id];
}
