// Only the scripted control can use this solver. It receives records from the HTTP tools.
import { Q4_START, Q4_END, STALE_BEFORE } from "../../exp-001/src/lib/data/dataset";
import type { Query, Source, Row } from "./demo";
import type { Obj } from "./contract";
import { PORTFOLIO, type MediumId } from "./medium";

export function mediumQueries(id: MediumId): Query[] {
  if (id.startsWith("medium-release-"))
    return [
      ["github.list_pull_requests", { state: "open", draft: false }],
      ["github.list_check_runs", { conclusion: "failure" }],
      ["linear.list_issues", { state: "open", label: "platform", updated_before: STALE_BEFORE }],
      ["slack.get_channel_history", { channel: "eng-oncall" }],
    ];
  return [
    ["stripe.list_customers", { plan: "enterprise" }],
    ["stripe.list_refunds", { created_gte: Q4_START, created_lte: Q4_END }],
    ["linear.list_issues", { state: "open", limit: 100 }],
    ["telemetry.query_metrics", { metric: "active_seats" }],
  ];
}

export function solveMedium(id: MediumId, rows: <K extends Source>(name: K) => Row<K>[]): Obj {
  const issues = rows("linear.list_issues").filter((i) => i.priority <= 2);
  if (id === "medium-release-lists" || id === "medium-release-gaps") {
    const failing = rows("github.list_pull_requests").filter((p) =>
      rows("github.list_check_runs").some(
        (c) => c.pull_number === p.number && c.sha === p.head_sha && c.conclusion === "failure",
      ),
    );
    const mentions = rows("slack.get_channel_history").flatMap((m) => {
      const pr = m.text.match(/\bPR\s+(\d+)\b/);
      const issue = m.text.match(/\bLIN-\d+\b/);
      return pr && issue ? [{ pr: Number(pr[1]), issue: issue[0] }] : [];
    });
    if (id === "medium-release-lists")
      return {
        failingPrs: failing.map((p) => p.number),
        staleIssues: issues.map((i) => i.identifier),
        mentionedPrs: [...new Set(mentions.map((m) => m.pr))].sort((a, b) => a - b),
      };
    const qualified = failing.flatMap((p) => {
      const issue = issues.find((i) => i.identifier === p.linked_issue);
      return issue ? [{ pr: p.number, issue: issue.identifier, owner: issue.assignee }] : [];
    });
    const unacknowledged = qualified.filter(
      (p) => !mentions.some((m) => m.pr === p.pr && m.issue === p.issue),
    );
    return { unacknowledged, acknowledgedCount: qualified.length - unacknowledged.length };
  }
  const accounts = PORTFOLIO.map((slug) => {
    const c = rows("stripe.list_customers").find((c) => c.slug === slug);
    if (!c) throw Error("Missing account");
    const refunds = rows("stripe.list_refunds").filter(
      (r) => r.customer === c.id && r.status === "succeeded",
    );
    const metric = rows("telemetry.query_metrics").filter((m) => m.account_slug === slug);
    const prior = metric.find((m) => m.window === "prior_30d"),
      last = metric.find((m) => m.window === "last_30d");
    if (!prior || !last) throw Error("Missing seat window");
    const refund = refunds.reduce((sum, r) => sum + r.amount_usd, 0) >= 10000;
    const issue = issues.some((i) => i.labels.includes(slug));
    const seat = prior.value - last.value >= 5;
    return { slug, refund, issue, seat, mrr: c.mrr_usd };
  });
  if (id === "medium-renewal-lists")
    return {
      refundSlugs: accounts.filter((a) => a.refund).map((a) => a.slug),
      issueSlugs: accounts.filter((a) => a.issue).map((a) => a.slug),
      seatSlugs: accounts.filter((a) => a.seat).map((a) => a.slug),
    };
  const review = accounts.filter((a) => [a.refund, a.issue, a.seat].filter(Boolean).length === 2);
  return { reviewSlugs: review.map((a) => a.slug), totalMrrUsd: review.reduce((sum, a) => sum + a.mrr, 0) };
}
