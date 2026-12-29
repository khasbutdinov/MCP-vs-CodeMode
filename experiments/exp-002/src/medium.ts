import { Q4_START, Q4_END, STALE_BEFORE } from "../../exp-001/src/lib/data/dataset";
import { liveDatasetClockGuidance } from "../../exp-001/src/lib/scenarios/guidance";

const engineering = ["GitHub", "Linear", "Slack"] as const;
const customer = ["Stripe", "Linear", "Telemetry"] as const;
const open = "An open issue has state backlog, todo or in_progress.";
const releaseRules = [
  "A failing PR is open, is not a draft and has a check with conclusion failure for its current head SHA.",
  `A stale issue is open, has label platform and priority 1 or 2, and was last updated before ${STALE_BEFORE}. ${open}`,
  "An on-call mention is a single message in eng-oncall naming both a PR number and a Linear issue identifier. Ignore other channels.",
];
export const PORTFOLIO = [
  "northwind-logistics",
  "helios-analytics",
  "brightline-health",
  "cobalt-freight",
  "meridian-payments",
  "ironleaf-security",
] as const;
const renewalRules = [
  `Consider only these enterprise account slugs: ${PORTFOLIO.join(", ")}. Count an account at most once per signal.`,
  `Refund signal: succeeded refunds from ${Q4_START} through ${Q4_END} inclusive total at least USD 10,000 per customer. Join refunds to customers by ID.`,
  `Issue signal: at least one open priority 1 or 2 issue with the exact account slug as a label. ${open}`,
  "Seat signal: active_seats fell by at least five for that account_slug. Subtract last_30d from prior_30d. Require both windows.",
];

export const MEDIUM = [
  {
    id: "medium-release-lists",
    title: "Release handoff",
    label: "Handoff",
    question:
      "Prepare three independent lists for the release handoff. Which PRs are failing, which platform issues are stale, and which PRs did on-call mention?",
    systems: engineering,
    rules: releaseRules,
    format:
      "{failingPrs, staleIssues, mentionedPrs}. Use unique numeric PR numbers and Linear identifiers in separate arrays. Do not intersect the lists.",
  },
  {
    id: "medium-release-gaps",
    title: "On-call gaps",
    label: "On-call",
    question:
      "Which failing PRs linked to stale platform issues still need an on-call acknowledgment? Name each owner and count how many qualifying PRs already have an acknowledgment.",
    systems: engineering,
    rules: [
      ...releaseRules,
      "Join linked_issue to the issue identifier. A qualifying PR needs both a failing head check and a stale linked issue. Count it as acknowledged only when on-call mentioned that same PR and linked issue together. Use the Linear assignee as owner.",
    ],
    format:
      "{unacknowledged, acknowledgedCount}. unacknowledged is an array of {pr, issue, owner} with a numeric PR number, a Linear identifier and the exact assignee name. acknowledgedCount is an integer.",
  },
  {
    id: "medium-renewal-lists",
    title: "Renewal watchlists",
    label: "Watchlists",
    question:
      "Prepare three independent watchlists for the renewal meeting. Which accounts have a large Q4 refund total, an open high-priority issue, or a drop in active seats?",
    systems: customer,
    rules: renewalRules,
    format:
      "{refundSlugs, issueSlugs, seatSlugs}. Use three arrays of unique account slugs. Evaluate each signal separately. An account may appear on multiple lists.",
  },
  {
    id: "medium-renewal-review",
    title: "Manual renewal review",
    label: "Review",
    question:
      "Which accounts need manual renewal review because they have exactly two of the three risk signals? What is their combined monthly recurring revenue?",
    systems: customer,
    rules: [
      ...renewalRules,
      "Accounts with all three signals go to automatic escalation. Exclude them from manual review. Sum mrr_usd once per account selected for manual review.",
    ],
    format: "{reviewSlugs, totalMrrUsd}. Use an array of unique account slugs and an integer in whole USD.",
  },
] as const;

export type MediumId = (typeof MEDIUM)[number]["id"];
export function isMedium(id: string): id is MediumId {
  return MEDIUM.some((s) => s.id === id);
}
export function mediumInput(id: MediumId) {
  const task = MEDIUM.find((s) => s.id === id);
  if (!task) throw Error("Unknown medium question");
  return {
    question: task.question,
    rules: [
      liveDatasetClockGuidance(),
      ...task.rules,
      `Return one concise JSON object with exactly these fields. ${task.format} Do not include raw records.`,
    ].join("\n"),
  };
}
