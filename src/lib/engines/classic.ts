import { Q4_END, Q4_START, STALE_BEFORE } from "../data/dataset";
import {
  contextFillPct,
  countTokens,
  estimateCostUsd,
  modeledLlmLatencyMs,
  previewJson,
} from "../tokens";
import { executeToolOrThrow } from "../tools/handlers";
import { allMcpSchemas, allSchemaTokenCost } from "../tools/registry";
import type { EngineMetrics, ScenarioId, StreamEvent } from "../types";
import { synthesizeHealth, synthesizeIncident, synthesizePr, synthesizeQ4 } from "./synthesize";

type Emit = (event: StreamEvent) => void;

const SYSTEM_PROMPT =
  "You are a Classic MCP agent. All tool JSON schemas are loaded into context. Call one tool at a time, read the full JSON payload, then continue until you can answer.";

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

  constructor(
    private emit: Emit,
    question: string,
  ) {
    this.schemaTokens = allSchemaTokenCost();
    this.contextTokens = this.schemaTokens + countTokens(SYSTEM_PROMPT) + countTokens(question);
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
    this.round += 1;
    const callPayload = { name, arguments: args };
    const callTokens = countTokens(callPayload);
    const inputTokens = this.contextTokens;
    this.billedInput += inputTokens;
    this.billedOutput += callTokens;
    this.emit({
      type: "llm_round",
      engine: "classic",
      round: this.round,
      purpose: `Select and invoke ${name}`,
      inputTokens,
      outputTokens: callTokens,
      contextFillPct: contextFillPct(this.contextTokens),
    });
    this.emit({ type: "tool_call", engine: "classic", round: this.round, name, args, callTokens });

    const t0 = Date.now();
    const data = executeToolOrThrow(name, args) as T;
    this.measuredExecMs += Date.now() - t0;
    this.toolCalls += 1;

    const resultTokens = countTokens(data);
    this.intermediate += callTokens + resultTokens;
    this.contextTokens += callTokens + resultTokens;
    this.emit({
      type: "tool_result",
      engine: "classic",
      round: this.round,
      name,
      resultTokens,
      preview: previewJson(data),
      contextTokens: this.contextTokens,
      contextFillPct: contextFillPct(this.contextTokens),
    });
    return data;
  }

  finish(result: unknown): { result: unknown; metrics: EngineMetrics } {
    this.round += 1;
    const outputTokens = countTokens(result);
    this.billedInput += this.contextTokens;
    this.billedOutput += outputTokens;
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
      estimatedCostUsd: estimateCostUsd(this.billedInput, this.billedOutput),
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
    const refunds = await session.call<Array<{ customer: string; amount_usd: number }>>("stripe.list_refunds", {
      created_gte: Q4_START,
      created_lte: Q4_END,
      limit: 100,
    });
    const customers = await session.call<Array<{ id: string; name: string; slug: string; mrr_usd: number; status: string; plan: string }>>(
      "stripe.list_customers",
      { limit: 100 },
    );
    const refundedIds = [...new Set(refunds.map((r) => r.customer))];
    for (const id of refundedIds) {
      await session.call("stripe.get_customer", { customer_id: id });
      await session.call("stripe.list_invoices", { customer: id, limit: 20 });
    }
    const issues = await session.call<Array<{ identifier: string; title: string; priority: number; state: string; labels: string[]; updatedAt: string }>>(
      "linear.list_issues",
      { state: "open", limit: 200 },
    );
    const high = issues.filter((i) => i.priority === 1 || i.priority === 2).slice(0, 6);
    for (const issue of high) {
      await session.call("linear.get_issue", { issue_id: issue.identifier });
    }
    const slackHits = await session.call<Array<{ channel: string; text: string; thread_ts: string | null; ts: string; user: string; reply_count: number }>>(
      "slack.search_messages",
      { query: "refund churn cancel", limit: 50 },
    );
    for (const hit of slackHits.filter((m) => m.thread_ts && m.reply_count > 0).slice(0, 3)) {
      await session.call("slack.get_thread", { channel: hit.channel, thread_ts: hit.thread_ts });
    }
    result = synthesizeQ4({ refunds, customers, issues, slackHits });
  } else if (scenarioId === "pr-velocity-stale-triage") {
    const pulls = await session.call<Array<{ number: number; title: string; linked_issue: string | null }>>("github.list_pull_requests", {
      state: "open",
      limit: 30,
    });
    const checks: Array<{ pull_number: number; name: string; conclusion: string | null }> = [];
    for (const pr of pulls) {
      const rows = await session.call<Array<{ pull_number: number; name: string; conclusion: string | null }>>("github.list_check_runs", {
        pull_number: pr.number,
      });
      checks.push(...rows);
      await session.call("github.get_pull_request", { pull_number: pr.number });
    }
    const issues = await session.call<Array<{ identifier: string; title: string; priority: number; state: string; labels: string[]; updatedAt: string }>>(
      "linear.list_issues",
      { state: "open", updated_before: STALE_BEFORE, limit: 200 },
    );
    const allOpen = await session.call<typeof issues>("linear.list_issues", { state: "open", limit: 200 });
    for (const pr of pulls.filter((p) => p.linked_issue).slice(0, 6)) {
      await session.call("linear.get_issue", { issue_id: pr.linked_issue });
    }
    void issues;
    result = synthesizePr({ pulls, issues: allOpen, checks });
  } else if (scenarioId === "incident-root-cause") {
    const errors = await session.call<Array<{ id: string; service: string; fingerprint: string; message: string; count: number; first_seen: string }>>(
      "telemetry.query_errors",
      { since: "2026-12-17T00:00:00.000Z", until: "2026-12-19T00:00:00.000Z" },
    );
    const spike = errors.slice().sort((a, b) => b.count - a.count)[0]!;
    await session.call("telemetry.get_error_group", { error_id: spike.id });
    await session.call("telemetry.get_trace", { fingerprint: spike.fingerprint, service: spike.service });
    await session.call("telemetry.list_alerts", { service: spike.service });
    const deployments = await session.call<Array<{ id: string; sha: string; service: string; created_at: string; environment: string }>>(
      "github.list_deployments",
      { environment: "production" },
    );
    const prodDeploys = deployments
      .filter((d) => d.service === spike.service && d.created_at <= spike.first_seen)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    const culpritDeploy = prodDeploys[prodDeploys.length - 1]!;
    await session.call("github.list_commits", { sha: culpritDeploy.sha });
    const commit = await session.call<{ sha: string; message: string; author: string; files: string[]; pull_number: number | null }>(
      "github.get_commit",
      { sha: culpritDeploy.sha },
    );
    const slackHits = await session.call<Array<{ channel: string; text: string; thread_ts: string | null; ts: string; user: string; reply_count: number }>>(
      "slack.search_messages",
      { query: "HMAC deploy dep_1042", channel: "incidents", limit: 20 },
    );
    const threadParent = slackHits.find((msg) => msg.thread_ts && msg.reply_count > 0) || slackHits[0];
    const thread = threadParent
      ? await session.call<typeof slackHits>("slack.get_thread", {
          channel: "incidents",
          thread_ts: threadParent.thread_ts || threadParent.ts,
        })
      : [];
    result = synthesizeIncident({ errors, deployments, commit, thread });
  } else {
    const customers = await session.call<Array<{ id: string; name: string; slug: string; mrr_usd: number; status: string; plan: string }>>(
      "stripe.list_customers",
      { limit: 100 },
    );
    const invoices = await session.call<Array<{ customer: string; status: string }>>("stripe.list_invoices", { limit: 200 });
    const subscriptions = await session.call<Array<{ customer: string; status: string }>>("stripe.list_subscriptions", {});
    const issues = await session.call<Array<{ identifier: string; title: string; priority: number; state: string; labels: string[]; updatedAt: string }>>(
      "linear.list_issues",
      { state: "open", limit: 200 },
    );
    const usage = await session.call<Array<{ account_slug: string; metric: string; window: string; value: number }>>("telemetry.query_metrics", {
      metric: "api_requests",
    });
    for (const customer of customers.filter((c) => c.status === "past_due" || c.plan === "enterprise").slice(0, 8)) {
      await session.call("stripe.get_customer", { customer_id: customer.id });
      await session.call("linear.list_issues", { state: "open", label: customer.slug, limit: 20 });
      await session.call("telemetry.query_metrics", { account_slug: customer.slug, metric: "api_requests" });
    }
    result = synthesizeHealth({ customers, invoices, subscriptions, issues, usage });
  }

  return session.finish(result);
}
