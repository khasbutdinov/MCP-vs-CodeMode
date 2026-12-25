type Refund = { customer: string; amount_usd: number };
type Customer = { id: string; name: string; slug: string; mrr_usd: number; status: string; plan: string };
type Issue = { identifier: string; title: string; priority: number; state: string; labels: string[]; updatedAt: string };
type SlackMsg = { channel: string; text: string; thread_ts: string | null; ts: string; user: string; reply_count: number };
type Pull = { number: number; title: string; linked_issue: string | null };
type Check = { pull_number: number; name: string; conclusion: string | null };
type ErrorGroup = { id: string; service: string; fingerprint: string; message: string; count: number; first_seen: string };
type Deployment = { id: string; sha: string; service: string; created_at: string; environment: string };
type Commit = { sha: string; message: string; author: string; files: string[]; pull_number: number | null };
type Invoice = { customer: string; status: string };
type Subscription = { customer: string; status: string };
type Metric = { account_slug: string; metric: string; window: string; value: number };

export function synthesizeQ4(input: {
  refunds: Refund[];
  customers: Customer[];
  issues: Issue[];
  slackHits: SlackMsg[];
}) {
  const customersById = Object.fromEntries(input.customers.map((c) => [c.id, c]));
  const refundedIds = [...new Set(input.refunds.map((r) => r.customer))];
  const accounts = refundedIds
    .map((id) => {
      const customer = customersById[id];
      if (!customer) throw new Error(`missing customer ${id}`);
      const refundTotal = input.refunds.filter((r) => r.customer === id).reduce((sum, r) => sum + r.amount_usd, 0);
      const openHighBugs = input.issues
        .filter((issue) => issue.labels.includes(customer.slug) && (issue.priority === 1 || issue.priority === 2))
        .map((issue) => ({ identifier: issue.identifier, title: issue.title, priority: issue.priority, state: issue.state }));
      const slackMentions = input.slackHits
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
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const atRisk = accounts.filter((a) => a.atRisk);
  const revenueAtRiskUsd = atRisk.reduce((sum, a) => sum + a.arrUsd, 0);
  return {
    scenario: "q4-churn-refund-audit",
    refundedAccountCount: accounts.length,
    atRiskAccountCount: atRisk.length,
    revenueAtRiskUsd,
    accounts,
    summary: `${atRisk.length} of ${accounts.length} Q4 refunded accounts still have open high-priority bugs, putting $${revenueAtRiskUsd.toLocaleString("en-US")} ARR at risk.`,
  };
}

export function synthesizePr(input: { pulls: Pull[]; issues: Issue[]; checks: Check[] }) {
  const STALE_BEFORE = "2026-12-11T00:00:00.000Z";
  const issuesById = Object.fromEntries(input.issues.map((issue) => [issue.identifier, issue]));
  const staleIssues = input.issues.filter((issue) => issue.updatedAt < STALE_BEFORE);
  const rows = input.pulls.map((pr) => {
    const prChecks = input.checks.filter((check) => check.pull_number === pr.number);
    const failing = prChecks.filter((check) => check.conclusion === "failure");
    const linked = pr.linked_issue ? issuesById[pr.linked_issue] : null;
    const staleLinked = Boolean(linked && linked.updatedAt < STALE_BEFORE);
    return {
      number: pr.number,
      title: pr.title,
      failingChecks: failing.map((check) => check.name),
      linkedIssue: pr.linked_issue,
      linkedIssueUpdatedAt: linked ? linked.updatedAt : null,
      staleLinked,
      flagged: failing.length > 0 && staleLinked,
    };
  });
  const flagged = rows.filter((row) => row.flagged);
  return {
    scenario: "pr-velocity-stale-triage",
    openPrCount: input.pulls.length,
    failingCiCount: rows.filter((row) => row.failingChecks.length > 0).length,
    staleIssueCount: staleIssues.length,
    flagged,
    summary: `${flagged.length} open PRs are failing CI and still linked to stale Linear issues.`,
  };
}

export function synthesizeIncident(input: {
  errors: ErrorGroup[];
  deployments: Deployment[];
  commit: Commit;
  thread: SlackMsg[];
}) {
  const spike = input.errors.slice().sort((a, b) => b.count - a.count)[0];
  if (!spike) throw new Error("no error spike");
  const prodDeploys = input.deployments
    .filter((d) => d.service === spike.service && d.created_at <= spike.first_seen)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const culpritDeploy = prodDeploys[prodDeploys.length - 1];
  if (!culpritDeploy) throw new Error("no culprit deploy");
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
      sha: input.commit.sha,
      message: input.commit.message,
      author: input.commit.author,
      files: input.commit.files,
      pullNumber: input.commit.pull_number,
    },
    slackThread: input.thread.map((msg) => ({ user: msg.user, text: msg.text, ts: msg.ts })),
    summary: `Error spike ${spike.fingerprint} started at ${spike.first_seen} after deploy ${culpritDeploy.id} of commit ${input.commit.sha}.`,
  };
}

export function synthesizeHealth(input: {
  customers: Customer[];
  invoices: Invoice[];
  subscriptions: Subscription[];
  issues: Issue[];
  usage: Metric[];
}) {
  function usageDrop(slug: string) {
    const prior = input.usage.find((row) => row.account_slug === slug && row.window === "prior_30d");
    const last = input.usage.find((row) => row.account_slug === slug && row.window === "last_30d");
    if (!prior || !last || prior.value === 0) return 0;
    return Math.round(((prior.value - last.value) / prior.value) * 100);
  }

  const ranked = input.customers
    .map((customer) => {
      const drop = usageDrop(customer.slug);
      const pastDueInvoices = input.invoices.filter((inv) => inv.customer === customer.id && inv.status === "past_due");
      const sub = input.subscriptions.find((row) => row.customer === customer.id);
      const openTickets = input.issues.filter((issue) => issue.labels.includes(customer.slug));
      const urgent = openTickets.filter((issue) => issue.priority === 1);
      const high = openTickets.filter((issue) => issue.priority === 2);
      let score = 0;
      const factors: string[] = [];
      if (drop >= 30) {
        score += 35;
        factors.push(`usage drop ${drop}%`);
      } else if (drop >= 15) {
        score += 20;
        factors.push(`usage drop ${drop}%`);
      }
      if (pastDueInvoices.length || customer.status === "past_due" || (sub && sub.status === "past_due")) {
        score += 25;
        factors.push("past-due billing");
      }
      if (urgent.length) {
        score += 20;
        factors.push(`${urgent.length} urgent ticket(s)`);
      }
      if (high.length) {
        score += 12;
        factors.push(`${high.length} high-priority ticket(s)`);
      }
      score += Math.min(12, openTickets.length * 3);
      if (openTickets.length) factors.push(`${openTickets.length} open ticket(s)`);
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
    })
    .sort((a, b) => b.score - a.score || b.mrrUsd - a.mrrUsd);

  const top = ranked.slice(0, 10);
  return {
    scenario: "enterprise-health-scoring",
    accountCount: input.customers.length,
    ranked: top,
    summary: `Scored ${input.customers.length} accounts. Highest risk: ${top[0]?.name} (${top[0]?.score}).`,
  };
}

export function canonicalAnswer(value: unknown): string {
  return JSON.stringify(value);
}
