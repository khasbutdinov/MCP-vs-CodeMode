import {
  BUILTIN_PRICING_MODEL,
  estimateCachedCostUsd,
  estimateUncachedCostUsd,
  modeledCachedInputTokens,
  type BilledRound,
} from "../pricing";
import { runInSandbox } from "../sandbox/run";
import { getDefaultScript } from "../scenarios/scripts";
import {
  contextFillPct,
  countTokens,
  modeledLlmLatencyMs,
} from "../tokens";
import { DISCOVER_TOOLS_SCHEMA, discoverTools } from "../tools/discover";
import type { EngineMetrics, ScenarioId, StreamEvent } from "../types";

type Emit = (event: StreamEvent) => void;

const SYSTEM_PROMPT =
  "You are a Code Mode agent. First discover a handful of typed SDK stubs, then write one orchestration script. Intermediate tool JSON stays inside the sandbox.";

export async function runCodeModeBuiltin(
  scenarioId: ScenarioId,
  question: string,
  emit: Emit,
  scriptOverride?: string,
  signal?: AbortSignal,
) {
  emit({ type: "engine_started", engine: "codemode" });
  const started = Date.now();
  let measuredExecMs = 0;
  let billedInput = 0;
  let billedOutput = 0;
  const rounds: BilledRound[] = [];

  const discoverSchemaTokens = countTokens(DISCOVER_TOOLS_SCHEMA);
  const questionTokens = countTokens(question) + countTokens(SYSTEM_PROMPT);
  let contextTokens = discoverSchemaTokens + questionTokens;
  const discoverPrefix = contextTokens;

  billedInput += contextTokens;
  const discoverCall = { name: "discover_tools", arguments: { query: scenarioId, limit: 5 } };
  const discoverOutput = countTokens(discoverCall);
  billedOutput += discoverOutput;
  rounds.push({
    inputTokens: contextTokens,
    outputTokens: discoverOutput,
    cacheablePrefixTokens: discoverPrefix,
  });
  emit({
    type: "llm_round",
    engine: "codemode",
    round: 1,
    purpose: "Call discover_tools instead of loading 32 schemas",
    inputTokens: contextTokens,
    outputTokens: discoverOutput,
    contextFillPct: contextFillPct(contextTokens),
  });

  const tDiscover = Date.now();
  const discovered = discoverTools(
    scenarioId === "q4-churn-refund-audit"
      ? "stripe refunds customers invoices linear high priority issues slack churn refund threads"
      : scenarioId === "pr-velocity-stale-triage"
        ? "github open pull requests check runs failing CI linear stale issues"
        : scenarioId === "incident-root-cause"
          ? "telemetry error spike github deployments commits slack incident thread"
          : "stripe customers invoices subscriptions linear issues telemetry usage metrics account health",
    5,
  );
  measuredExecMs += Date.now() - tDiscover;

  const stubTokens = discovered.reduce((sum, tool) => sum + tool.tokens, 0);
  contextTokens += countTokens(discovered.map((d) => d.stub));
  emit({
    type: "discover",
    engine: "codemode",
    query: discovered.map((d) => d.name).join(", "),
    tools: discovered.map((d) => ({ name: d.name, stub: d.stub, tokens: d.tokens })),
    tokens: stubTokens,
    contextFillPct: contextFillPct(contextTokens),
  });

  const script = scriptOverride ?? getDefaultScript(scenarioId);
  billedInput += contextTokens;
  const scriptTokens = countTokens(script);
  billedOutput += scriptTokens;
  rounds.push({
    inputTokens: contextTokens,
    outputTokens: scriptTokens,
    cacheablePrefixTokens: countTokens(SYSTEM_PROMPT) + countTokens(question),
  });
  emit({
    type: "llm_round",
    engine: "codemode",
    round: 2,
    purpose: "Modeled turn: write one orchestration script against the discovered stubs",
    inputTokens: contextTokens,
    outputTokens: scriptTokens,
    contextFillPct: contextFillPct(contextTokens),
  });
  emit({ type: "sandbox_start", engine: "codemode", scriptPreview: script.slice(0, 240) });

  const sandbox = await runInSandbox(script, {
    onLog: (line) => emit({ type: "sandbox_log", engine: "codemode", line }),
    signal,
  });
  measuredExecMs += sandbox.latencyMs;

  if (!sandbox.ok) {
    emit({ type: "engine_error", engine: "codemode", error: sandbox.error ?? "Sandbox failed" });
    throw new Error(sandbox.error ?? "Sandbox failed");
  }

  const outputTokens = countTokens(sandbox.result);
  emit({
    type: "sandbox_done",
    engine: "codemode",
    latencyMs: sandbox.latencyMs,
    resultTokens: outputTokens,
  });

  const modeled = modeledLlmLatencyMs(2, billedInput);
  const metrics: EngineMetrics = {
    engine: "codemode",
    roundTrips: 2,
    toolCalls: 1,
    tokens: {
      schemas: discoverSchemaTokens + stubTokens,
      intermediate: 0,
      output: outputTokens + scriptTokens,
      total: discoverSchemaTokens + stubTokens + outputTokens + scriptTokens,
    },
    billedInputTokens: billedInput,
    billedOutputTokens: billedOutput,
    latencyMs: modeled + measuredExecMs,
    modeledLlmMs: modeled,
    measuredExecMs,
    estimatedCostUsd: estimateUncachedCostUsd(rounds, BUILTIN_PRICING_MODEL),
    estimatedCostUsdCached: estimateCachedCostUsd(rounds, BUILTIN_PRICING_MODEL),
    pricingModel: BUILTIN_PRICING_MODEL,
    cachedInputTokens: modeledCachedInputTokens(rounds, BUILTIN_PRICING_MODEL),
    contextWindowTokens: contextTokens + scriptTokens,
    contextFillPct: contextFillPct(contextTokens + scriptTokens),
  };

  emit({ type: "engine_final", engine: "codemode", result: sandbox.result, metrics });
  return { result: sandbox.result, metrics, script, stdout: sandbox.stdout, latencyMs: Date.now() - started };
}
