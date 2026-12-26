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
    "Return one concise JSON object with: refundedAccountCount, atRiskAccountCount, revenueAtRiskUsd, accounts (name, arrUsd, atRisk, openHighBugCount), and summary. Do not dump raw tool payloads.",
  "pr-velocity-stale-triage":
    "Return one concise JSON object with: flagged (array of { number, title, linkedIssue }), flaggedCount, and summary. Do not dump raw tool payloads.",
  "incident-root-cause":
    "Return one concise JSON object with: spikeFingerprint, culpritDeployId, culpritSha, slackCorroborated (boolean), and summary. Do not dump raw tool payloads.",
  "enterprise-health-scoring":
    "Return one concise JSON object with: accountCount, ranked (top accounts as { name, score }), and summary. Do not dump raw tool payloads.",
};

const DATE_RULES: Record<ScenarioId, string> = {
  "q4-churn-refund-audit": `Q4 in this dataset is ${Q4_START} through ${Q4_END}. High-priority bugs are open Linear issues with priority 1 or 2. ARR is 12 times monthly recurring revenue.`,
  "pr-velocity-stale-triage": `A Linear issue is stale when updatedAt is earlier than ${STALE_BEFORE}. Compare issue timestamps to that cutoff, not to Date.now() or a 30-day window from the wall clock.`,
  "incident-root-cause": `The December 18 incident window is ${INCIDENT_WINDOW_START} through ${INCIDENT_WINDOW_END}. Match the largest error spike in that window to the preceding production deployment.`,
  "enterprise-health-scoring":
    "Usage windows in telemetry are already labeled prior_30d and last_30d relative to the frozen dataset clock. Do not recompute those windows from Date.now().",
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
    "The script already runs inside an async function body, so you can use await directly.",
    "Call APIs as namespace.method, for example await github.list_deployments({...}). Do not call underscore globals such as github_list_deployments, and do not use globalThis.",
    "Do not wrap the script in an async IIFE such as (async () => { ... })().",
    "End with return <finalAnswer>; directly.",
    "Return only JavaScript, no markdown.",
    "Available APIs:",
    stubText,
    liveScenarioGuidance(scenarioId),
  ].join("\n");
}
