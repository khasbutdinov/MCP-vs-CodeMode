import {
  INCIDENT_WINDOW_END,
  INCIDENT_WINDOW_START,
  Q4_END,
  Q4_START,
  STALE_BEFORE,
} from "../../exp-001/src/lib/data/dataset";
import { liveDatasetClockGuidance } from "../../exp-001/src/lib/scenarios/guidance";

const refunds = `Count only succeeded refunds created from ${Q4_START} through ${Q4_END} inclusive. Join Stripe records on customer ID.`;
const accounts =
  "Match a Linear issue to the customer whose slug is an exact label. Match GitHub linked_issue to the Linear identifier. Open issues have state backlog, todo or in_progress. ARR in USD is 12 times mrr_usd.";
const seats =
  "Lost seats equal prior_30d minus last_30d for the active_seats metric by account_slug. Require both windows.";
const pulls = "Consider only open, non-draft pull requests.";
const all = ["GitHub", "Linear", "Stripe", "Slack", "Telemetry"];

export const HARD = [
  {
    id: "hard-incident-exposure",
    title: "Incident exposure",
    label: "Incident",
    systems: all,
    question:
      "Trace the largest December 18 error spike through the production change to the affected customer. Which release could we roll back to, which two issues matter, and what ARR, Q4 refunds and overdue invoices are involved?",
    rules: [
      `Take the highest-count error group overlapping ${INCIDENT_WINDOW_START} through ${INCIDENT_WINDOW_END}. Select the latest successful production deployment of that service at or before first_seen. Verify its release SHA.`,
      "Use the incidents thread naming that deployment to identify the proposed rollback and the incident follow-up issue. Verify the rollback is the preceding successful production deployment of the same service.",
      "Trace the deployed commit to its pull request, including closed ones. Use the PR's linked customer issue to identify the account. Verify both Linear issues are open. Sum amount_due_usd for past_due invoices only.",
      accounts,
      refunds,
    ],
    format:
      "{errorId, deployId, rollbackDeployId, sha, pr, incidentIssue, customerIssue, customerId, arrUsd, refundUsd, pastDueUsd}. Use Linear identifiers and the deployed commit SHA. pr is a number.",
  },
  {
    id: "hard-release-queues",
    title: "Release queues",
    label: "Release",
    systems: all,
    question:
      "Before the release, identify stale failing PRs that on-call missed and green fixes waiting on reviews for refunded customers who lost at least five seats. How much ARR is waiting on review?",
    rules: [
      pulls,
      accounts,
      refunds,
      seats,
      `Use checks for the PR head SHA only. An unacknowledged PR has a failed check, an open issue updated before ${STALE_BEFORE}, and no single eng-oncall message naming both its PR number and its issue identifier.`,
      "For the review queue require at least one check, all checks successful, a pending or changes_requested review, and an open P1 or P2 linked issue for a Q4 refund recipient with at least five lost seats. Count that queue's ARR once per distinct customer.",
    ],
    format:
      "{unacknowledged, waiting, waitingArrUsd}. unacknowledged is an array of {pr, issue, assignee}. waiting is an array of {pr, issue, reviewState, customerId, lostSeats}. Use numeric PR numbers, Linear identifiers, Linear assignee names and the exact review state.",
  },
  {
    id: "hard-renewal-coverage",
    title: "Renewal coverage by time zone",
    label: "Coverage",
    systems: ["GitHub", "Linear", "Stripe", "Slack"],
    question:
      "Which support shifts need to cover Q4 refund recipients with renewal risk? Group the exposure by engineer time zone and identify customers without a proposed fix. How much ARR is uncovered?",
    rules: [
      accounts,
      refunds,
      pulls,
      "Require an open P1 or P2 issue and a cs-escalations message with a non-null thread_ts naming the customer and mentioning renewal, churn or cancel. Match case-insensitively.",
      "Assign each customer once, to the highest-priority qualifying issue (lowest priority number, then smallest identifier). Look up its assignee's exact Slack tz. A proposed fix is a qualifying PR linked to that issue. Group by tz. Sum the customers' ARR and all their Q4 refund amounts once per customer. Include zones with no gaps. Count uncovered ARR across all zones.",
    ],
    format:
      "{zones, uncoveredArrUsd}. zones is an array of {tz, customerIds, arrUsd, refundUsd, uncoveredIds}. Use arrays of Stripe customer IDs for customerIds and uncoveredIds.",
  },
  {
    id: "hard-rescue-budget",
    title: "Renewal plan under a staffing limit",
    label: "Capacity",
    systems: ["GitHub", "Linear", "Stripe", "Telemetry"],
    question:
      "Which enterprise accounts should the team help to protect the most ARR in four engineer-days? Replan from scratch for five days. Which accounts change, and how much more ARR can be protected?",
    rules: [
      accounts,
      pulls,
      seats,
      "Eligible enterprise customers are not canceled, lost at least four active seats and have at least one open P1 or P2 issue. Each eligible account costs one day plus one day if no qualifying PR links to any such issue, plus one day for any past_due invoice. Each surcharge applies at most once.",
      "Either fully fund an account or leave it out. Maximize total ARR within each budget independently. Break ties by fewer days used, then the lexicographically smallest sorted list of customer IDs. Report the gain from five days over four.",
    ],
    format:
      "{eligibleCount, fourDays, fiveDays, addedIds, removedIds, gainUsd}. Each plan has {customerIds, daysUsed, arrUsd}. Use arrays of Stripe IDs. addedIds and removedIds compare the five-day plan to the four-day plan.",
  },
] as const;

export type HardId = (typeof HARD)[number]["id"];
export function isHard(id: string): id is HardId {
  return HARD.some((task) => task.id === id);
}

export function hardInput(id: HardId) {
  const task = HARD.find((t) => t.id === id);
  if (!task) throw Error("Unknown hard scenario");
  return {
    question: task.question,
    rules: [
      liveDatasetClockGuidance(),
      ...task.rules,
      `Return one concise JSON object with exactly these fields. ${task.format} Use whole USD amounts. Do not include raw records.`,
    ].join("\n"),
  };
}
