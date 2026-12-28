import type { Scenario, ScenarioId } from "../types";

export const SCENARIOS: Scenario[] = [
  {
    id: "q4-churn-refund-audit",
    title: "Q4 Churn & Refund Audit",
    question:
      "Which Q4 refunded accounts still have open high-priority Linear bugs, what Slack threads corroborate churn risk, and what ARR is at risk? revenueAtRiskUsd is the sum of ARR for those at-risk refunded accounts.",
    systems: ["Stripe", "Linear", "Slack"],
    discoverQuery: "stripe billing refunds refunded customers invoices arr linear high priority bugs issues slack churn refund threads",
    classicSummary: "Loads all 32 schemas, then batches independent refund, customer, issue, and Slack calls in parallel rounds.",
    codeModeSummary: "Discovers Stripe, Linear, and Slack stubs, then runs one sandbox script that joins the datasets locally.",
  },
  {
    id: "pr-velocity-stale-triage",
    title: "PR Velocity & Stale Issue Triage",
    question:
      "Which open GitHub pull requests are failing CI and still linked to stale Linear issues?",
    systems: ["GitHub", "Linear"],
    discoverQuery: "github open pull requests check runs failing CI linear stale issues bugs",
    classicSummary: "Lists open PRs, then fetches check runs and linked Linear issues in parallel batches.",
    codeModeSummary: "Discovers GitHub and Linear stubs and correlates PRs, checks, and stale issues inside the sandbox.",
  },
  {
    id: "incident-root-cause",
    title: "Incident Root-Cause Correlation",
    question:
      "Match the December 18 error spike to the production deployment and identify the culprit commit, with Slack corroboration.",
    systems: ["Telemetry", "GitHub", "Slack"],
    discoverQuery: "telemetry error spike fingerprint github deployments commits sha slack incident thread",
    classicSummary: "Queries errors, deployments, and Slack in parallel, then hydrates the culprit commit and thread.",
    codeModeSummary: "Discovers telemetry, GitHub, and Slack stubs and joins the spike to the preceding production deploy in-process.",
  },
  {
    id: "enterprise-health-scoring",
    title: "Enterprise Account Health Scoring",
    question:
      "Score every account by usage drop, billing problems, and open tickets, then return the top 10 accounts in a ranked risk list.",
    systems: ["Stripe", "Linear", "Telemetry"],
    discoverQuery: "stripe billing customers invoices subscriptions arr linear issues tickets telemetry usage metrics account health",
    classicSummary: "Pulls billing and usage lists in one parallel round, then fans out per-account lookups together.",
    codeModeSummary: "Discovers billing, issue, and telemetry stubs and scores every account in one sandbox pass.",
  },
];

export function getScenario(id: string): Scenario | undefined {
  return SCENARIOS.find((s) => s.id === id);
}

export function isScenarioId(id: string): id is ScenarioId {
  return SCENARIOS.some((s) => s.id === id);
}
