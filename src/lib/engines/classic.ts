import { Q4_END, Q4_START, STALE_BEFORE } from "../data/dataset";
import {
  BUILTIN_PRICING_MODEL,
  estimateCachedCostUsd,
  estimateUncachedCostUsd,
  modeledCachedInputTokens,
  type BilledRound,
} from "../pricing";
import {
  contextFillPct,
  countTokens,
  modeledLlmLatencyMs,
  previewJson,
} from "../tokens";
import { executeToolOrThrow } from "../tools/handlers";
import { allMcpSchemas, allSchemaTokenCost } from "../tools/registry";
import type { EngineMetrics, ScenarioId, StreamEvent } from "../types";
import { synthesizeHealth, synthesizeIncident, synthesizePr, synthesizeQ4 } from "./synthesize";

type Emit = (event: StreamEvent) => void;

const SYSTEM_PROMPT =
  "You are a Classic MCP agent. All tool JSON schemas are loaded into context. Call independent tools in parallel in the same round, read the full JSON payloads, then continue until you can answer.";

type ParallelCall = { name: string; args: unknown };

class ClassicSession {
  round = 0;
  toolCalls = 0;
  contextTokens: number;
  billedInput = 0;
  billedOutput = 0;
  intermediate = 0;
  schemaTokens: number;
  started = Date.now();
  measuredExecMs = 0;
  cacheablePrefixTokens: number;
  rounds: BilledRound[] = [];

  constructor(
    private emit: Emit,
    question: string,
  ) {
    this.schemaTokens = allSchemaTokenCost();
    const systemTokens = countTokens(SYSTEM_PROMPT);
    const questionTokens = countTokens(question);
    this.cacheablePrefixTokens = this.schemaTokens + systemTokens + questionTokens;
    this.contextTokens = this.cacheablePrefixTokens;
  }

  loadSchemas() {
    this.emit({
      type: "schemas_loaded",
      engine: "classic",
      toolCount: 32,
      tokens: this.schemaTokens,
      contextFillPct: contextFillPct(this.contextTokens),
      preview: previewJson(allMcpSchemas(), 280),
    });
  }

  async call<T>(name: string, args: unknown): Promise<T> {
    const [result] = await this.callParallel<T>([{ name, args }]);
    return result as T;
  }

  async callParallel<T = unknown>(calls: ParallelCall[]): Promise<T[]> {
    if (calls.length === 0) return [];
    this.round += 1;
    const callPayloads = calls.map((call) => ({ name: call.name, arguments: call.args }));
    const callTokens = callPayloads.map((payload) => countTokens(payload));
    const outputTokens = callTokens.reduce((sum, n) => sum + n, 0);
    const inputTokens = this.contextTokens;
    this.billedInput += inputTokens;
    this.billedOutput += outputTokens;
    this.rounds.push({
      inputTokens,
      outputTokens,
      cacheablePrefixTokens: this.cacheablePrefixTokens,
    });
    this.emit({
      type: "llm_round",
      engine: "classic",
      round: this.round,
      purpose:
        calls.length === 1
          ? `Select and invoke ${calls[0]!.name}`
          : `Invoke ${calls.length} independent tools in parallel`,
      inputTokens,
      outputTokens,
      contextFillPct: contextFillPct(this.contextTokens),
    });

    const results: T[] = [];
    for (let i = 0; i < calls.length; i++) {
      const call = calls[i]!;
      this.emit({
        type: "tool_call",
        engine: "classic",
        round: this.round,
        name: call.name,
        args: call.args,
        callTokens: callTokens[i]!,
      });
    }

    const t0 = Date.now();
    const executed = calls.map((call) => executeToolOrThrow(call.name, call.args) as T);
    this.measuredExecMs += Date.now() - t0;
    this.toolCalls += calls.length;

    for (let i = 0; i < calls.length; i++) {
      const call = calls[i]!;
      const data = executed[i]!;
      const resultTokens = countTokens(data);
      this.intermediate += callTokens[i]! + resultTokens;
      this.contextTokens += callTokens[i]! + resultTokens;
      this.emit({
        type: "tool_result",
        engine: "classic",
        round: this.round,
        name: call.name,
        resultTokens,
        preview: previewJson(data),
        contextTokens: this.contextTokens,
        contextFillPct: contextFillPct(this.contextTokens),
      });
      results.push(data);
    }
    return results;
  }

  finish(result: unknown): { result: unknown; metrics: EngineMetrics } {
    this.round += 1;
    const outputTokens = countTokens(result);
    this.billedInput += this.contextTokens;
    this.billedOutput += outputTokens;
    this.rounds.push({
      inputTokens: this.contextTokens,
      outputTokens,
      cacheablePrefixTokens: this.cacheablePrefixTokens,
    });
    this.emit({
      type: "llm_round",
      engine: "classic",
      round: this.round,
      purpose: "Synthesize the final answer from accumulated tool payloads",
      inputTokens: this.contextTokens,
      outputTokens,
      contextFillPct: contextFillPct(this.contextTokens + outputTokens),
    });

    const modeled = modeledLlmLatencyMs(this.round, this.billedInput);
    const metrics: EngineMetrics = {
      engine: "classic",
      roundTrips: this.round,
      toolCalls: this.toolCalls,
      tokens: {
        schemas: this.schemaTokens,
        intermediate: this.intermediate,
        output: outputTokens,
        total: this.schemaTokens + this.intermediate + outputTokens,
      },
      billedInputTokens: this.billedInput,
      billedOutputTokens: this.billedOutput,
      latencyMs: modeled + this.measuredExecMs,
      modeledLlmMs: modeled,
      measuredExecMs: this.measuredExecMs,
      estimatedCostUsd: estimateUncachedCostUsd(this.rounds, BUILTIN_PRICING_MODEL),
      estimatedCostUsdCached: estimateCachedCostUsd(this.rounds, BUILTIN_PRICING_MODEL),
      pricingModel: BUILTIN_PRICING_MODEL,
      cachedInputTokens: modeledCachedInputTokens(this.rounds, BUILTIN_PRICING_MODEL),
      contextWindowTokens: this.contextTokens + outputTokens,
      contextFillPct: contextFillPct(this.contextTokens + outputTokens),
    };
    this.emit({ type: "engine_final", engine: "classic", result, metrics });
    return { result, metrics };
  }
}

export async function runClassicBuiltin(scenarioId: ScenarioId, question: string, emit: Emit) {
  emit({ type: "engine_started", engine: "classic" });
  const session = new ClassicSession(emit, question);
  session.loadSchemas();

  let result: unknown;
  if (scenarioId === "q4-churn-refund-audit") {
    const [refunds, customers, issues, slackHits] = await session.callParallel([
      { name: "stripe.list_refunds", args: { created_gte: Q4_START, created_lte: Q4_END, limit: 100 } },
      { name: "stripe.list_customers", args: { limit: 100 } },
      { name: "linear.list_issues", args: { state: "open", limit: 200 } },
      { name: "slack.search_messages", args: { query: "refund churn cancel", limit: 50 } },
    ]);
    const refundRows = refunds as Array<{ customer: string; amount_usd: number }>;
    const customerRows = customers as Array<{ id: string; name: string; slug: string; mrr_usd: number; status: string; plan: string }>;
    const issueRows = issues as Array<{ identifier: string; title: string; priority: number; state: string; labels: string[]; updatedAt: string }>;
    const slackRows = slackHits as Array<{ channel: string; text: string; thread_ts: string | null; ts: string; user: string; reply_count: number }>;
    const refundedIds = [...new Set(refundRows.map((r) => r.customer))];
    const high = issueRows.filter((i) => i.priority === 1 || i.priority === 2).slice(0, 6);
    const threads = slackRows.filter((m) => m.thread_ts && m.reply_count > 0).slice(0, 3);
    await session.callParallel([
      ...refundedIds.flatMap((id) => [
        { name: "stripe.get_customer", args: { customer_id: id } },
        { name: "stripe.list_invoices", args: { customer: id, limit: 20 } },
      ]),
      ...high.map((issue) => ({ name: "linear.get_issue", args: { issue_id: issue.identifier } })),
      ...threads.map((hit) => ({ name: "slack.get_thread", args: { channel: hit.channel, thread_ts: hit.thread_ts } })),
    ]);
    result = synthesizeQ4({ refunds: refundRows, customers: customerRows, issues: issueRows, slackHits: slackRows });
  } else if (scenarioId === "pr-velocity-stale-triage") {
    const [pulls, issues, allOpen] = await session.callParallel([
      { name: "github.list_pull_requests", args: { state: "open", limit: 30 } },
      { name: "linear.list_issues", args: { state: "open", updated_before: STALE_BEFORE, limit: 200 } },
      { name: "linear.list_issues", args: { state: "open", limit: 200 } },
    ]);
    const pullRows = pulls as Array<{ number: number; title: string; linked_issue: string | null }>;
    const issueRows = issues as Array<{ identifier: string; title: string; priority: number; state: string; labels: string[]; updatedAt: string }>;
    const allOpenRows = allOpen as typeof issueRows;
    const followUps: ParallelCall[] = [];
    for (const pr of pullRows) {
      followUps.push({ name: "github.list_check_runs", args: { pull_number: pr.number } });
      followUps.push({ name: "github.get_pull_request", args: { pull_number: pr.number } });
    }
    for (const pr of pullRows.filter((p) => p.linked_issue).slice(0, 6)) {
      followUps.push({ name: "linear.get_issue", args: { issue_id: pr.linked_issue } });
    }
    const followResults = await session.callParallel(followUps);
    const checks: Array<{ pull_number: number; name: string; conclusion: string | null }> = [];
    let cursor = 0;
    for (let i = 0; i < pullRows.length; i++) {
      const rows = followResults[cursor] as Array<{ pull_number: number; name: string; conclusion: string | null }>;
      checks.push(...rows);
      cursor += 2;
    }
    void issueRows;
    result = synthesizePr({ pulls: pullRows, issues: allOpenRows, checks });
  } else if (scenarioId === "incident-root-cause") {
    const [errors, deployments, slackHits] = await session.callParallel([
      {
        name: "telemetry.query_errors",
        args: { since: "2026-12-17T00:00:00.000Z", until: "2026-12-19T00:00:00.000Z" },
      },
      { name: "github.list_deployments", args: { environment: "production" } },
      { name: "slack.search_messages", args: { query: "HMAC deploy dep_1042", channel: "incidents", limit: 20 } },
    ]);
    const errorRows = errors as Array<{ id: string; service: string; fingerprint: string; message: string; count: number; first_seen: string }>;
    const deploymentRows = deployments as Array<{ id: string; sha: string; service: string; created_at: string; environment: string }>;
    const slackRows = slackHits as Array<{ channel: string; text: string; thread_ts: string | null; ts: string; user: string; reply_count: number }>;
    const spike = errorRows.slice().sort((a, b) => b.count - a.count)[0]!;
    await session.callParallel([
      { name: "telemetry.get_error_group", args: { error_id: spike.id } },
      { name: "telemetry.get_trace", args: { fingerprint: spike.fingerprint, service: spike.service } },
      { name: "telemetry.list_alerts", args: { service: spike.service } },
    ]);
    const prodDeploys = deploymentRows
      .filter((d) => d.service === spike.service && d.created_at <= spike.first_seen)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    const culpritDeploy = prodDeploys[prodDeploys.length - 1]!;
    const threadParent = slackRows.find((msg) => msg.thread_ts && msg.reply_count > 0) || slackRows[0];
    const follow = await session.callParallel([
      { name: "github.list_commits", args: { sha: culpritDeploy.sha } },
      { name: "github.get_commit", args: { sha: culpritDeploy.sha } },
      ...(threadParent
        ? [{ name: "slack.get_thread", args: { channel: "incidents", thread_ts: threadParent.thread_ts || threadParent.ts } }]
        : []),
    ]);
    const commitRow = follow[1] as { sha: string; message: string; author: string; files: string[]; pull_number: number | null };
    const thread = threadParent ? (follow[2] as typeof slackRows) : [];
    result = synthesizeIncident({ errors: errorRows, deployments: deploymentRows, commit: commitRow, thread });
  } else {
    const [customers, invoices, subscriptions, issues, usage] = await session.callParallel([
      { name: "stripe.list_customers", args: { limit: 100 } },
      { name: "stripe.list_invoices", args: { limit: 200 } },
      { name: "stripe.list_subscriptions", args: {} },
      { name: "linear.list_issues", args: { state: "open", limit: 200 } },
      { name: "telemetry.query_metrics", args: { metric: "api_requests" } },
    ]);
    const customerRows = customers as Array<{ id: string; name: string; slug: string; mrr_usd: number; status: string; plan: string }>;
    const invoiceRows = invoices as Array<{ customer: string; status: string }>;
    const subscriptionRows = subscriptions as Array<{ customer: string; status: string }>;
    const issueRows = issues as Array<{ identifier: string; title: string; priority: number; state: string; labels: string[]; updatedAt: string }>;
    const usageRows = usage as Array<{ account_slug: string; metric: string; window: string; value: number }>;
    const fanOut: ParallelCall[] = [];
    for (const customer of customerRows.filter((c) => c.status === "past_due" || c.plan === "enterprise").slice(0, 8)) {
      fanOut.push({ name: "stripe.get_customer", args: { customer_id: customer.id } });
      fanOut.push({ name: "linear.list_issues", args: { state: "open", label: customer.slug, limit: 20 } });
      fanOut.push({ name: "telemetry.query_metrics", args: { account_slug: customer.slug, metric: "api_requests" } });
    }
    await session.callParallel(fanOut);
    result = synthesizeHealth({
      customers: customerRows,
      invoices: invoiceRows,
      subscriptions: subscriptionRows,
      issues: issueRows,
      usage: usageRows,
    });
  }

  return session.finish(result);
}
