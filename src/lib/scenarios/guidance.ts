import {
  DATASET_NOW,
  INCIDENT_WINDOW_END,
  INCIDENT_WINDOW_START,
  Q4_END,
  Q4_START,
  STALE_BEFORE,
} from "../data/dataset";
import type { ScenarioId } from "../types";

const OUTPUT_REQUIREMENTS: Record<ScenarioId, string> = {
  "q4-churn-refund-audit":
    "Return one concise JSON object with exactly these top-level keys: refundedAccountCount, atRiskAccountCount, revenueAtRiskUsd, accounts, summary. Each accounts item must include name, arrUsd, atRisk, and openHighBugCount. refundedAccountCount is the number of unique customers with at least one refund created in Q4. An account is atRisk when it is in that refunded set AND still has at least one open Linear issue with priority 1 or 2 whose labels include the customer's slug. atRiskAccountCount is the number of at-risk refunded accounts. arrUsd is 12 * mrr_usd for that customer. revenueAtRiskUsd is the sum of arrUsd over at-risk refunded accounts only; do not use refund totals as revenue at risk. openHighBugCount is the number of those open high-priority Linear issues for the account. Do not dump raw tool payloads.",
  "pr-velocity-stale-triage":
    "Return one concise JSON object with exactly these top-level keys: flagged, flaggedCount, summary. flagged is an array of { number, title, linkedIssue }. Flag an open pull request only when it has at least one CI check run with conclusion \"failure\" AND its linked Linear issue is stale. flaggedCount is flagged.length. Do not dump raw tool payloads.",
  "incident-root-cause":
    "Return one concise JSON object with exactly these top-level keys: spikeFingerprint, culpritDeployId, culpritSha, slackCorroborated, summary. spikeFingerprint is the fingerprint of the error group with the highest count in the incident window. culpritDeployId and culpritSha identify the latest production deployment of that spike's service whose created_at is at or before the spike first_seen. slackCorroborated is a boolean: true when an incidents-channel Slack thread mentions the spike, the deploy, or the culprit commit. Do not dump raw tool payloads.",
  "enterprise-health-scoring":
    "Return one concise JSON object with exactly these top-level keys: accountCount, ranked, summary. Score every customer account. accountCount is the number of accounts scored, not the length of ranked. ranked is the top 10 accounts only, each { name, score }, after sorting by score descending and then mrr_usd descending. Do not dump raw tool payloads.",
};

const DATE_RULES: Record<ScenarioId, string> = {
  "q4-churn-refund-audit": `Q4 in this dataset is ${Q4_START} through ${Q4_END}. High-priority bugs are open Linear issues with priority 1 or 2. ARR is 12 times monthly recurring revenue (mrr_usd). Join Linear issues to accounts by matching issue labels to the Stripe customer slug.`,
  "pr-velocity-stale-triage": `A Linear issue is stale when updatedAt is earlier than ${STALE_BEFORE}. Compare issue timestamps to that cutoff, not to Date.now() or a 30-day window from the wall clock. Match a pull request to Linear through linked_issue.`,
  "incident-root-cause": `The December 18 incident window is ${INCIDENT_WINDOW_START} through ${INCIDENT_WINDOW_END}. Match the largest error spike in that window to the preceding production deployment of the same service.`,
  "enterprise-health-scoring": [
    "Usage windows in telemetry are already labeled prior_30d and last_30d relative to the frozen dataset clock. Do not recompute those windows from Date.now().",
    "usageDropPct is 0 when prior_30d api_requests is missing or 0; otherwise round(((prior_30d - last_30d) / prior_30d) * 100).",
    "Start each account score at 0. Add 35 if usageDropPct >= 30, otherwise add 20 if usageDropPct >= 15.",
    "Add 25 if the account has any past_due invoice, or customer status is past_due, or subscription status is past_due.",
    "Add 20 if the account has at least one open Linear issue with priority 1. Add 12 if the account has at least one open Linear issue with priority 2.",
    "Add min(12, openTicketCount * 3), where openTicketCount is the number of open Linear issues whose labels include the account slug.",
    "Join Linear issues to accounts by slug labels. Join telemetry rows by account_slug. Join invoices and subscriptions by Stripe customer id.",
  ].join(" "),
};

export function liveDatasetClockGuidance(): string {
  return `The sample dataset is frozen. Treat ${DATASET_NOW} as the current time ("now"). Do not use Date.now(), new Date(), or the wall clock when interpreting timestamps.`;
}

export function liveScenarioGuidance(scenarioId: ScenarioId): string {
  return [liveDatasetClockGuidance(), DATE_RULES[scenarioId], OUTPUT_REQUIREMENTS[scenarioId]].join("\n");
}

export function classicLiveSystemPrompt(scenarioId: ScenarioId): string {
  return [
    "You are a Classic MCP agent. Independent tools may be called in parallel in the same turn. After you have enough evidence, reply with a single JSON object and no markdown.",
    liveScenarioGuidance(scenarioId),
  ].join("\n");
}

export function codeModeWriteSystemPrompt(scenarioId: ScenarioId, stubText: string): string {
  return [
    "You write one JavaScript script for a sandbox.",
    "ALWAYS return executable JavaScript in this step. Never return raw JSON, a JSON object, a markdown fence, or a prose answer. The sandbox executes your entire reply as a script; a JSON object is a SyntaxError.",
    "The script already runs inside an async function body, so you can use await directly.",
    "Call APIs as namespace.method, for example await github.list_deployments({...}). Do not call underscore globals such as github_list_deployments, and do not use globalThis.",
    "Each method resolves to the Promise return type declared in the stubs. Use those exact JSON field names. List methods return bare arrays, not wrapped objects.",
    "Do not wrap the script in an async IIFE such as (async () => { ... })().",
    "End with return <finalAnswer>; directly. Compute the required result object in JavaScript and return that value.",
    "Return only JavaScript, no markdown.",
    "Available APIs:",
    stubText,
    liveScenarioGuidance(scenarioId),
  ].join("\n");
}
