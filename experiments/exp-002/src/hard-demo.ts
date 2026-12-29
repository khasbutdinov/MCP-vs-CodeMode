// Scripted control only. Derive every answer from the records received over HTTP.
import {
  INCIDENT_WINDOW_START,
  INCIDENT_WINDOW_END,
  Q4_START,
  Q4_END,
  STALE_BEFORE,
} from "../../exp-001/src/lib/data/dataset";
import type { HardId } from "./hard";
import type { Obj } from "./contract";
import type { Query, Source, Row } from "./demo";

export function hardQueries(task: HardId): Query[] {
  const customers: Query = ["stripe.list_customers", { plan: "enterprise" }];
  const refunds: Query = ["stripe.list_refunds", { created_gte: Q4_START, created_lte: Q4_END }];
  const invoices: Query = ["stripe.list_invoices", { status: "past_due" }];
  const issues: Query = ["linear.list_issues", { state: "open" }];
  const pulls: Query = ["github.list_pull_requests", { state: "open", draft: false }];
  const seats: Query = ["telemetry.query_metrics", { metric: "active_seats" }];
  const history = (channel: string): Query => ["slack.get_channel_history", { channel }];
  switch (task) {
    case "hard-incident-exposure":
      return [
        ["telemetry.query_errors", { since: INCIDENT_WINDOW_START, until: INCIDENT_WINDOW_END }],
        ["github.list_deployments", { environment: "production" }],
        ["github.list_commits", {}],
        ["github.list_pull_requests", { state: "all" }],
        history("incidents"),
        issues,
        ["stripe.list_customers", {}],
        refunds,
        invoices,
      ];
    case "hard-release-queues":
      return [
        pulls,
        ["github.list_check_runs", {}],
        ["github.list_reviews", {}],
        issues,
        history("eng-oncall"),
        ["stripe.list_customers", {}],
        refunds,
        seats,
      ];
    case "hard-renewal-coverage":
      return [
        ["stripe.list_customers", {}],
        refunds,
        issues,
        history("cs-escalations"),
        ["slack.list_users", {}],
        pulls,
      ];
    case "hard-rescue-budget":
      return [customers, invoices, seats, issues, pulls];
  }
}

type Plan = { customerIds: string[]; daysUsed: number; arrUsd: number };
type Option = { id: string; days: number; arr: number };

// Find the best subset for each capacity. Iterate backward so an account is used once.
export function allocate(options: Option[], capacity: number) {
  const best: Plan[] = Array.from({ length: capacity + 1 }, () => ({
    customerIds: [],
    daysUsed: 0,
    arrUsd: 0,
  }));
  for (const { id, days, arr } of [...options].sort((a, b) => a.id.localeCompare(b.id))) {
    for (let budget = capacity; budget >= days; budget--) {
      const prev = best[budget - days];
      const next = {
        customerIds: [...prev.customerIds, id],
        daysUsed: prev.daysUsed + days,
        arrUsd: prev.arrUsd + arr,
      };
      const old = best[budget];
      if (
        next.arrUsd > old.arrUsd ||
        (next.arrUsd === old.arrUsd &&
          (next.daysUsed < old.daysUsed ||
            (next.daysUsed === old.daysUsed && next.customerIds.join(",") < old.customerIds.join(","))))
      )
        best[budget] = next;
    }
  }
  return best[capacity];
}
function requireRow<T>(row: T | undefined) {
  if (row === undefined) throw Error("Missing evidence in the scripted control");
  return row;
}
export function solveHard(task: HardId, rows: <K extends Source>(source: K) => Row<K>[]): Obj {
  const accounts = rows("stripe.list_customers");
  const issues = rows("linear.list_issues");
  const prs = rows("github.list_pull_requests");
  const messages = rows("slack.get_channel_history");
  const refunds = rows("stripe.list_refunds").filter((r) => r.status === "succeeded");
  const refundUsd = (id: string) =>
    refunds.filter((r) => r.customer === id).reduce((s, r) => s + r.amount_usd, 0);
  const due = rows("stripe.list_invoices");
  const high = (slug: string) => issues.filter((i) => i.priority <= 2 && i.labels.includes(slug));
  function lost(slug: string) {
    const seats = rows("telemetry.query_metrics").filter((m) => m.account_slug === slug);
    const prior = seats.find((m) => m.window === "prior_30d");
    const last = seats.find((m) => m.window === "last_30d");
    return prior && last ? prior.value - last.value : -Infinity;
  }
  if (task === "hard-incident-exposure") {
    const spike = requireRow(rows("telemetry.query_errors").sort((a, b) => b.count - a.count)[0]);
    const releases = rows("github.list_deployments")
      .filter(
        (d) => d.service === spike.service && d.status === "success" && d.created_at <= spike.first_seen,
      )
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    const [release, rollback] = releases;
    const thread = requireRow(messages.find((m) => m.text.includes(release.id))).thread_ts;
    const text = messages
      .filter((m) => thread && m.thread_ts === thread)
      .map((m) => m.text)
      .join(" ");
    if (release.sha !== spike.release_sha || !text.includes(rollback.id) || !text.includes(rollback.sha))
      throw Error("Conflicting release evidence");
    const incident = requireRow(issues.find((i) => i.identifier === text.match(/LIN-\d+/)?.[0]));
    const commit = requireRow(rows("github.list_commits").find((c) => c.sha === release.sha));
    const pr = requireRow(prs.find((p) => p.number === commit.pull_number));
    const issue = requireRow(issues.find((i) => i.identifier === pr.linked_issue));
    const c = requireRow(accounts.find((a) => issue.labels.includes(a.slug)));
    return {
      errorId: spike.id,
      deployId: release.id,
      rollbackDeployId: rollback.id,
      sha: release.sha,
      pr: pr.number,
      incidentIssue: incident.identifier,
      customerIssue: issue.identifier,
      customerId: c.id,
      arrUsd: c.mrr_usd * 12,
      refundUsd: refundUsd(c.id),
      pastDueUsd: due.filter((i) => i.customer === c.id).reduce((n, i) => n + i.amount_due_usd, 0),
    };
  }
  if (task === "hard-release-queues") {
    const unacknowledged = [],
      waiting = [];
    for (const p of prs) {
      const issue = issues.find((i) => i.identifier === p.linked_issue);
      if (!issue) continue;
      const checks = rows("github.list_check_runs").filter(
        (k) => k.pull_number === p.number && k.sha === p.head_sha,
      );
      const mentioned = messages.some(
        (m) => m.text.includes(String(p.number)) && m.text.includes(issue.identifier),
      );
      if (checks.some((k) => k.conclusion === "failure") && issue.updatedAt < STALE_BEFORE && !mentioned)
        unacknowledged.push({ pr: p.number, issue: issue.identifier, assignee: issue.assignee });
      const review = rows("github.list_reviews").find((r) => r.pull_number === p.number);
      const c = accounts.find((a) => issue.labels.includes(a.slug));
      if (
        issue.priority <= 2 &&
        checks.length &&
        checks.every((k) => k.conclusion === "success") &&
        review &&
        ["pending", "changes_requested"].includes(review.state) &&
        c &&
        refunds.some((r) => r.customer === c.id) &&
        lost(c.slug) >= 5
      )
        waiting.push({
          pr: p.number,
          issue: issue.identifier,
          reviewState: review.state,
          customerId: c.id,
          lostSeats: lost(c.slug),
        });
    }
    const ids = new Set(waiting.map((r) => r.customerId));
    return {
      unacknowledged,
      waiting,
      waitingArrUsd: accounts.filter((c) => ids.has(c.id)).reduce((s, c) => s + c.mrr_usd * 12, 0),
    };
  }
  if (task === "hard-renewal-coverage") {
    const zones = new Map<
      string,
      { tz: string; customerIds: string[]; arrUsd: number; refundUsd: number; uncoveredIds: string[] }
    >();
    let uncoveredArrUsd = 0;
    for (const c of accounts) {
      const issue = high(c.slug).sort(
        (a, b) => a.priority - b.priority || a.identifier.localeCompare(b.identifier),
      )[0];
      if (
        !issue ||
        !refunds.some((r) => r.customer === c.id) ||
        !messages.some(
          (m) =>
            m.thread_ts &&
            m.text.toLowerCase().includes(c.name.toLowerCase()) &&
            /renewal|churn|cancel/i.test(m.text),
        )
      )
        continue;
      const tz = requireRow(rows("slack.list_users").find((u) => u.name === issue.assignee)).tz;
      const zone = zones.get(tz) ?? {
        tz,
        customerIds: [] as string[],
        arrUsd: 0,
        refundUsd: 0,
        uncoveredIds: [] as string[],
      };
      zone.customerIds.push(c.id);
      zone.arrUsd += 12 * c.mrr_usd;
      zone.refundUsd += refundUsd(c.id);
      if (!prs.some((p) => p.linked_issue === issue.identifier)) {
        zone.uncoveredIds.push(c.id);
        uncoveredArrUsd += 12 * c.mrr_usd;
      }
      zones.set(tz, zone);
    }
    return { zones: [...zones.values()], uncoveredArrUsd };
  }
  const options: Option[] = [];
  for (const c of accounts) {
    const tickets = high(c.slug);
    if (c.status === "canceled" || lost(c.slug) < 4 || !tickets.length) continue;
    const noFix = !prs.some((p) => tickets.some((i) => p.linked_issue === i.identifier));
    options.push({
      id: c.id,
      arr: c.mrr_usd * 12,
      days: 1 + Number(noFix) + Number(due.some((i) => i.customer === c.id)),
    });
  }
  const fourDays = allocate(options, 4),
    fiveDays = allocate(options, 5);
  const diff = (a: Plan, b: Plan) => a.customerIds.filter((id) => !b.customerIds.includes(id));
  return {
    eligibleCount: options.length,
    fourDays,
    fiveDays,
    addedIds: diff(fiveDays, fourDays),
    removedIds: diff(fourDays, fiveDays),
    gainUsd: fiveDays.arrUsd - fourDays.arrUsd,
  };
}
