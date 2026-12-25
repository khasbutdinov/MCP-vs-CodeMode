import type { Scenario, ScenarioId } from "../types";

export const SCENARIOS: Scenario[] = [
  {
    id: "q4-churn-refund-audit",
    title: "Q4 Churn & Refund Audit",
    question:
      "Which Q4 refunded accounts still have open high-priority Linear bugs, what Slack threads corroborate churn risk, and what ARR is at risk?",
    systems: ["Stripe", "Linear", "Slack"],
    discoverQuery: "stripe refunds customers invoices linear high priority issues slack churn refund threads",
    classicSummary: "Loads all 32 schemas, then walks refunds, customers, invoices, issues, and Slack one tool call at a time.",
    codeModeSummary: "Discovers Stripe, Linear, and Slack stubs, then runs one sandbox script that joins the datasets locally.",
  },
  {
    id: "pr-velocity-stale-triage",
    title: "PR Velocity & Stale Issue Triage",
    question:
      "Which open GitHub pull requests are failing CI and still linked to stale Linear issues?",
    systems: ["GitHub", "Linear"],
    discoverQuery: "github open pull requests check runs failing CI linear stale issues",
    classicSummary: "Lists open PRs, then fetches check runs per PR and hydrates each linked Linear issue sequentially.",
    codeModeSummary: "Discovers GitHub and Linear stubs and correlates PRs, checks, and stale issues inside the sandbox.",
  },
  {
    id: "incident-root-cause",
    title: "Incident Root-Cause Correlation",
    question:
      "Match the December 18 error spike to the production deployment and identify the culprit commit, with Slack corroboration.",
    systems: ["Telemetry", "GitHub", "Slack"],
    discoverQuery: "telemetry error spike github deployments commits slack incident thread",
    classicSummary: "Queries errors, deployments, commits, and the incident channel across many sequential tool calls.",
    codeModeSummary: "Discovers telemetry, GitHub, and Slack stubs and joins the spike to the preceding production deploy in-process.",
  },
  {
    id: "enterprise-health-scoring",
    title: "Enterprise Account Health Scoring",
    question:
      "Score 40+ accounts by usage drop, billing problems, and open tickets, then return a ranked risk list.",
    systems: ["Stripe", "Linear", "Telemetry"],
    discoverQuery: "stripe customers invoices subscriptions linear issues telemetry usage metrics account health",
    classicSummary: "Pulls customers, then fans out invoices, subscriptions, tickets, and usage metrics account by account.",
    codeModeSummary: "Discovers billing, issue, and telemetry stubs and scores every account in one sandbox pass.",
  },
];

export function getScenario(id: string): Scenario | undefined {
  return SCENARIOS.find((s) => s.id === id);
}

export function isScenarioId(id: string): id is ScenarioId {
  return SCENARIOS.some((s) => s.id === id);
}
