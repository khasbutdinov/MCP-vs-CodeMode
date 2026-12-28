import {
  DATASET,
  INCIDENT_WINDOW_END,
  INCIDENT_WINDOW_START,
  Q4_END,
  Q4_START,
} from "../data/dataset";
import { synthesizeHealth, synthesizeIncident, synthesizePr, synthesizeQ4 } from "../engines/synthesize";
import { executeToolOrThrow } from "../tools/handlers";
import type { ScenarioId } from "../types";

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : null;
}

function asArray(value: unknown): unknown[] | null {
  return Array.isArray(value) ? value : null;
}

function projectQ4Account(value: unknown): JsonRecord | null {
  const account = asRecord(value);
  if (!account) return null;
  const openHighBugCount =
    typeof account.openHighBugCount === "number"
      ? account.openHighBugCount
      : Array.isArray(account.openHighBugs)
        ? account.openHighBugs.length
        : undefined;
  return {
    name: account.name,
    arrUsd: account.arrUsd,
    atRisk: account.atRisk,
    openHighBugCount,
  };
}

function projectFlaggedPr(value: unknown): JsonRecord | null {
  const row = asRecord(value);
  if (!row) return null;
  return {
    number: row.number,
    title: row.title,
    linkedIssue: row.linkedIssue ?? row.linked_issue ?? null,
  };
}

function projectRankedAccount(value: unknown): JsonRecord | null {
  const row = asRecord(value);
  if (!row) return null;
  return { name: row.name, score: row.score };
}

/**
 * Project a live concise answer or a builtin rich answer onto the official
 * structured fields for a scenario. Free-text `summary` is omitted here;
 * `answersEqual` also ignores a top-level summary if one is present.
 */
export function projectStructuredAnswer(scenarioId: ScenarioId, value: unknown): unknown {
  const obj = asRecord(value);
  if (!obj) return value;

  if (scenarioId === "q4-churn-refund-audit") {
    const accounts = asArray(obj.accounts)?.map(projectQ4Account) ?? null;
    return {
      refundedAccountCount: obj.refundedAccountCount,
      atRiskAccountCount: obj.atRiskAccountCount,
      revenueAtRiskUsd: obj.revenueAtRiskUsd,
      accounts,
    };
  }

  if (scenarioId === "pr-velocity-stale-triage") {
    const flagged = asArray(obj.flagged)?.map(projectFlaggedPr) ?? null;
    return {
      flagged,
      flaggedCount: typeof obj.flaggedCount === "number" ? obj.flaggedCount : flagged?.length,
    };
  }

  if (scenarioId === "incident-root-cause") {
    const spike = asRecord(obj.spike);
    const deploy = asRecord(obj.culpritDeploy);
    const commit = asRecord(obj.culpritCommit);
    const slackCorroborated =
      typeof obj.slackCorroborated === "boolean"
        ? obj.slackCorroborated
        : Array.isArray(obj.slackThread)
          ? obj.slackThread.length > 0
          : undefined;
    return {
      spikeFingerprint: obj.spikeFingerprint ?? spike?.fingerprint,
      culpritDeployId: obj.culpritDeployId ?? deploy?.id,
      culpritSha: obj.culpritSha ?? commit?.sha ?? deploy?.sha,
      slackCorroborated,
    };
  }

  const ranked = asArray(obj.ranked)?.map(projectRankedAccount) ?? null;
  return {
    accountCount: obj.accountCount,
    ranked,
  };
}

function incidentSlackCorroborated(fingerprint: string, deployId: string, sha: string): boolean {
  const needles = [fingerprint, deployId, sha].map((item) => item.toLowerCase());
  return DATASET.slack.some((message) => {
    if (message.channel !== "incidents") return false;
    const text = message.text.toLowerCase();
    return needles.some((needle) => needle.length > 0 && text.includes(needle));
  });
}

function buildQ4GroundTruth() {
  const refunds = executeToolOrThrow("stripe.list_refunds", {
    created_gte: Q4_START,
    created_lte: Q4_END,
    limit: 100,
  }) as Array<{ customer: string; amount_usd: number }>;
  const customers = executeToolOrThrow("stripe.list_customers", { limit: 100 }) as Array<{
    id: string;
    name: string;
    slug: string;
    mrr_usd: number;
    status: string;
    plan: string;
  }>;
  const issues = executeToolOrThrow("linear.list_issues", { state: "open", limit: 200 }) as Array<{
    identifier: string;
    title: string;
    priority: number;
    state: string;
    labels: string[];
    updatedAt: string;
  }>;
  const slackHits = executeToolOrThrow("slack.search_messages", {
    query: "refund churn cancel",
    limit: 50,
  }) as Array<{ channel: string; text: string; thread_ts: string | null; ts: string; user: string; reply_count: number }>;
  return projectStructuredAnswer(
    "q4-churn-refund-audit",
    synthesizeQ4({ refunds, customers, issues, slackHits }),
  );
}

function buildPrGroundTruth() {
  const pulls = executeToolOrThrow("github.list_pull_requests", { state: "open", limit: 30 }) as Array<{
    number: number;
    title: string;
    linked_issue: string | null;
  }>;
  const issues = executeToolOrThrow("linear.list_issues", { state: "open", limit: 200 }) as Array<{
    identifier: string;
    title: string;
    priority: number;
    state: string;
    labels: string[];
    updatedAt: string;
  }>;
  const checks = executeToolOrThrow("github.list_check_runs", {}) as Array<{
    pull_number: number;
    name: string;
    conclusion: string | null;
  }>;
  return projectStructuredAnswer("pr-velocity-stale-triage", synthesizePr({ pulls, issues, checks }));
}

function buildIncidentGroundTruth() {
  const errors = executeToolOrThrow("telemetry.query_errors", {
    since: INCIDENT_WINDOW_START,
    until: INCIDENT_WINDOW_END,
  }) as Array<{ id: string; service: string; fingerprint: string; message: string; count: number; first_seen: string }>;
  const deployments = executeToolOrThrow("github.list_deployments", { environment: "production" }) as Array<{
    id: string;
    sha: string;
    service: string;
    created_at: string;
    environment: string;
  }>;
  const spike = errors.slice().sort((a, b) => b.count - a.count)[0];
  if (!spike) throw new Error("no error spike");
  const prodDeploys = deployments
    .filter((deployment) => deployment.service === spike.service && deployment.created_at <= spike.first_seen)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const culpritDeploy = prodDeploys[prodDeploys.length - 1];
  if (!culpritDeploy) throw new Error("no culprit deploy");
  const commit = executeToolOrThrow("github.get_commit", { sha: culpritDeploy.sha }) as {
    sha: string;
    message: string;
    author: string;
    files: string[];
    pull_number: number | null;
  };
  const rich = synthesizeIncident({ errors, deployments, commit, thread: [] });
  return {
    ...(projectStructuredAnswer("incident-root-cause", rich) as JsonRecord),
    slackCorroborated: incidentSlackCorroborated(spike.fingerprint, culpritDeploy.id, commit.sha),
  };
}

function buildHealthGroundTruth() {
  const customers = executeToolOrThrow("stripe.list_customers", { limit: 100 }) as Array<{
    id: string;
    name: string;
    slug: string;
    mrr_usd: number;
    status: string;
    plan: string;
  }>;
  const invoices = executeToolOrThrow("stripe.list_invoices", { limit: 200 }) as Array<{ customer: string; status: string }>;
  const subscriptions = executeToolOrThrow("stripe.list_subscriptions", {}) as Array<{ customer: string; status: string }>;
  const issues = executeToolOrThrow("linear.list_issues", { state: "open", limit: 200 }) as Array<{
    identifier: string;
    title: string;
    priority: number;
    state: string;
    labels: string[];
    updatedAt: string;
  }>;
  const usage = executeToolOrThrow("telemetry.query_metrics", { metric: "api_requests" }) as Array<{
    account_slug: string;
    metric: string;
    window: string;
    value: number;
  }>;
  return projectStructuredAnswer(
    "enterprise-health-scoring",
    synthesizeHealth({ customers, invoices, subscriptions, issues, usage }),
  );
}

const BUILDERS: Record<ScenarioId, () => unknown> = {
  "q4-churn-refund-audit": buildQ4GroundTruth,
  "pr-velocity-stale-triage": buildPrGroundTruth,
  "incident-root-cause": buildIncidentGroundTruth,
  "enterprise-health-scoring": buildHealthGroundTruth,
};

/** Deterministic structured answer for a scenario, computed from the frozen dataset. */
export function getGroundTruth(scenarioId: ScenarioId): unknown {
  return BUILDERS[scenarioId]();
}
