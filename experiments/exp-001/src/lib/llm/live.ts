import { publicErrorMessage } from "../errors";
import {
  estimateCachedCostUsd,
  estimateUncachedCostUsd,
  modeledCachedInputTokens,
  pricingModelForProvider,
  type BilledRound,
} from "../pricing";
import { runInSandbox } from "../sandbox/run";
import { getScenario } from "../scenarios/catalog";
import {
  contextFillPct,
  countTokens,
  previewJson,
} from "../tokens";
import { classicLiveSystemPrompt, codeModeWriteSystemPrompt } from "../scenarios/guidance";
import { DISCOVER_DEFAULT_LIMIT, discoverTools, formatDiscoveredSdk } from "../tools/discover";
import { executeTool } from "../tools/handlers";
import { allMcpSchemas, allSchemaTokenCost } from "../tools/registry";
import type { EngineMetrics, LiveLlmConfig, ScenarioId, StreamEvent } from "../types";
import {
  anthropicClassicTools,
  anthropicDiscoverTools,
  completeAnthropic,
  completeOpenAI,
  openaiClassicTools,
  openaiDiscoverTools,
  type LlmTurn,
} from "./providers";

type Emit = (event: StreamEvent) => void;

const MAX_CLASSIC_ROUNDS = 16;
const MAX_CODE_REPAIRS = 1;

function recordTurn(rounds: BilledRound[], turn: LlmTurn, cacheablePrefixTokens: number) {
  rounds.push({
    inputTokens: turn.inputTokens,
    outputTokens: turn.outputTokens,
    cacheablePrefixTokens,
    cachedInputTokens: turn.cachedInputTokens,
    cacheWriteTokens: turn.cacheWriteTokens,
  });
}

export async function runClassicLive(
  scenarioId: ScenarioId,
  question: string,
  live: LiveLlmConfig,
  emit: Emit,
  signal?: AbortSignal,
) {
  emit({ type: "engine_started", engine: "classic" });
  const schemaTokens = allSchemaTokenCost();
  emit({
    type: "schemas_loaded",
    engine: "classic",
    toolCount: 32,
    tokens: schemaTokens,
    contextFillPct: contextFillPct(schemaTokens),
    preview: previewJson(allMcpSchemas(), 280),
  });

  const system = classicLiveSystemPrompt(scenarioId);
  let billedInput = 0;
  let billedOutput = 0;
  let toolCalls = 0;
  let intermediate = 0;
  let round = 0;
  let measuredExecMs = 0;
  const started = Date.now();
  const model = pricingModelForProvider(live.provider);
  const rounds: BilledRound[] = [];
  const cacheablePrefixTokens = schemaTokens + countTokens(system) + countTokens(question);

  const openaiMessages: unknown[] = [
    { role: "system", content: system },
    { role: "user", content: question },
  ];
  const anthropicMessages: unknown[] = [{ role: "user", content: question }];

  let finalText = "";
  for (let i = 0; i < MAX_CLASSIC_ROUNDS; i++) {
    round += 1;
    const turn =
      live.provider === "openai"
        ? await completeOpenAI({ apiKey: live.apiKey, messages: openaiMessages, tools: openaiClassicTools(), signal })
        : await completeAnthropic({
            apiKey: live.apiKey,
            system,
            messages: anthropicMessages,
            tools: anthropicClassicTools(),
            signal,
          });
    billedInput += turn.inputTokens;
    billedOutput += turn.outputTokens;
    recordTurn(rounds, turn, cacheablePrefixTokens);
    emit({
      type: "llm_round",
      engine: "classic",
      round,
      purpose: turn.toolCalls.length
        ? turn.toolCalls.length === 1
          ? "Model requested a tool call"
          : `Model requested ${turn.toolCalls.length} parallel tool calls`
        : "Model produced a final answer",
      inputTokens: turn.inputTokens,
      outputTokens: turn.outputTokens,
      contextFillPct: contextFillPct(billedInput),
    });

    if (turn.toolCalls.length === 0) {
      finalText = turn.text;
      break;
    }

    if (live.provider === "openai") {
      openaiMessages.push({
        role: "assistant",
        content: turn.text || null,
        tool_calls: turn.toolCalls.map((call) => ({
          id: call.id,
          type: "function",
          function: { name: call.name.replaceAll(".", "_"), arguments: JSON.stringify(call.arguments ?? {}) },
        })),
      });
    } else {
      anthropicMessages.push({
        role: "assistant",
        content: turn.toolCalls.map((call) => ({
          type: "tool_use",
          id: call.id,
          name: call.name.replaceAll(".", "_"),
          input: call.arguments ?? {},
        })),
      });
    }

    for (const call of turn.toolCalls) {
      emit({
        type: "tool_call",
        engine: "classic",
        round,
        name: call.name,
        args: call.arguments,
        callTokens: countTokens(call),
      });
    }

    const t0 = Date.now();
    const outcomes = turn.toolCalls.map((call) => executeTool(call.name, call.arguments));
    measuredExecMs += Date.now() - t0;

    const toolResultsAnthropic: unknown[] = [];
    for (let i = 0; i < turn.toolCalls.length; i++) {
      const call = turn.toolCalls[i]!;
      const outcome = outcomes[i]!;
      toolCalls += 1;
      const payload = outcome.ok ? outcome.data : { error: outcome.error };
      const resultTokens = countTokens(payload);
      intermediate += countTokens(call) + resultTokens;
      emit({
        type: "tool_result",
        engine: "classic",
        round,
        name: call.name,
        resultTokens,
        preview: previewJson(payload),
        contextTokens: billedInput + intermediate,
        contextFillPct: contextFillPct(billedInput + intermediate),
      });
      if (live.provider === "openai") {
        openaiMessages.push({
          role: "tool",
          tool_call_id: call.id,
          content: JSON.stringify(payload),
        });
      } else {
        toolResultsAnthropic.push({
          type: "tool_result",
          tool_use_id: call.id,
          content: JSON.stringify(payload),
        });
      }
    }
    if (live.provider === "anthropic") {
      anthropicMessages.push({ role: "user", content: toolResultsAnthropic });
    }
  }

  const result = parseMaybeJson(finalText) ?? { summary: finalText || "No final answer", scenario: scenarioId };
  const outputTokens = countTokens(result);
  const metrics: EngineMetrics = {
    engine: "classic",
    roundTrips: round,
    toolCalls,
    tokens: {
      schemas: schemaTokens,
      intermediate,
      output: outputTokens,
      total: schemaTokens + intermediate + outputTokens,
    },
    billedInputTokens: billedInput,
    billedOutputTokens: billedOutput,
    latencyMs: Date.now() - started,
    modeledLlmMs: Date.now() - started - measuredExecMs,
    measuredExecMs,
    estimatedCostUsd: estimateUncachedCostUsd(rounds, model),
    estimatedCostUsdCached: estimateCachedCostUsd(rounds, model),
    pricingModel: model,
    cachedInputTokens: modeledCachedInputTokens(rounds, model),
    contextWindowTokens: billedInput,
    contextFillPct: contextFillPct(billedInput),
  };
  emit({ type: "engine_final", engine: "classic", result, metrics });
  return { result, metrics };
}

async function completeTurn(
  live: LiveLlmConfig,
  system: string,
  user: string,
  tools: { openai: unknown[]; anthropic: unknown[] },
  signal?: AbortSignal,
  extraMessages?: { openai: unknown[]; anthropic: unknown[] },
): Promise<LlmTurn> {
  if (live.provider === "openai") {
    return completeOpenAI({
      apiKey: live.apiKey,
      messages: extraMessages?.openai ?? [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      tools: tools.openai,
      signal,
    });
  }
  return completeAnthropic({
    apiKey: live.apiKey,
    system,
    messages: extraMessages?.anthropic ?? [{ role: "user", content: user }],
    tools: tools.anthropic,
    signal,
  });
}

export async function runCodeModeLive(
  scenarioId: ScenarioId,
  question: string,
  live: LiveLlmConfig,
  emit: Emit,
  scriptOverride?: string,
  signal?: AbortSignal,
) {
  emit({ type: "engine_started", engine: "codemode" });
  const scenario = getScenario(scenarioId)!;
  const started = Date.now();
  let billedInput = 0;
  let billedOutput = 0;
  let measuredExecMs = 0;
  let round = 0;
  const model = pricingModelForProvider(live.provider);
  const rounds: BilledRound[] = [];

  const discoverSystem =
    "Call discover_tools with a focused query for this task. Name every data source the question needs (billing, issues, chat, source control, deploys, telemetry). Request up to 12 tools. Do not answer the question yet, and do not return JSON or JavaScript on this turn.";
  const discoverTurn = await completeTurn(
    live,
    discoverSystem,
    question,
    { openai: openaiDiscoverTools(), anthropic: anthropicDiscoverTools() },
    signal,
  );
  round += 1;
  billedInput += discoverTurn.inputTokens;
  billedOutput += discoverTurn.outputTokens;
  recordTurn(rounds, discoverTurn, countTokens(discoverSystem) + countTokens(question));
  emit({
    type: "llm_round",
    engine: "codemode",
    round,
    purpose: "Discover a small set of typed SDK stubs",
    inputTokens: discoverTurn.inputTokens,
    outputTokens: discoverTurn.outputTokens,
    contextFillPct: contextFillPct(discoverTurn.inputTokens),
  });

  const discoverArgs =
    discoverTurn.toolCalls[0] && typeof discoverTurn.toolCalls[0].arguments === "object"
      ? (discoverTurn.toolCalls[0].arguments as { query?: string; limit?: number })
      : undefined;
  const queryArg = discoverArgs?.query ? String(discoverArgs.query) : scenario.discoverQuery;
  const tDiscover = Date.now();
  // Always load the default diversified window so a model-supplied limit of 5
  // cannot drop a namespace the query named.
  const discovered = discoverTools(queryArg, DISCOVER_DEFAULT_LIMIT);
  measuredExecMs += Date.now() - tDiscover;
  const stubTokens = discovered.reduce((sum, tool) => sum + tool.tokens, 0);
  emit({
    type: "discover",
    engine: "codemode",
    query: queryArg,
    tools: discovered.map((d) => ({ name: d.name, stub: d.stub, tokens: d.tokens })),
    tokens: stubTokens,
    contextFillPct: contextFillPct(stubTokens),
  });

  const stubText = formatDiscoveredSdk(discovered);
  const writeSystem = codeModeWriteSystemPrompt(scenarioId, stubText);

  let script = scriptOverride?.trim() ? scriptOverride : "";
  if (!script) {
    const writeTurn = await completeTurn(live, writeSystem, question, { openai: [], anthropic: [] }, signal);
    round += 1;
    billedInput += writeTurn.inputTokens;
    billedOutput += writeTurn.outputTokens;
    recordTurn(rounds, writeTurn, countTokens(writeSystem) + countTokens(question));
    emit({
      type: "llm_round",
      engine: "codemode",
      round,
      purpose: "Generate the orchestration script",
      inputTokens: writeTurn.inputTokens,
      outputTokens: writeTurn.outputTokens,
      contextFillPct: contextFillPct(writeTurn.inputTokens),
    });
    script = stripFences(writeTurn.text);
  }

  let sandbox = await runGeneratedScript(script, emit, signal);
  measuredExecMs += sandbox.latencyMs;
  let repairs = 0;

  while (!sandbox.ok && repairs < MAX_CODE_REPAIRS && !scriptOverride) {
    repairs += 1;
    const sanitized = publicErrorMessage(sandbox.error ?? "Sandbox failed.", "Sandbox failed.");
    emit({
      type: "sandbox_error",
      engine: "codemode",
      error: sanitized,
      repairRound: repairs,
    });
    const repairUser = [
      question,
      "",
      "The previous script failed in the sandbox. Fix it and return only executable JavaScript. Never return raw JSON.",
      "The script already runs inside an async function body. Call namespace.method APIs, do not wrap the script in an unreturned async IIFE, and end with return <finalAnswer>;.",
      "Previous script:",
      script || "(empty)",
      "Sanitized error:",
      sanitized,
    ].join("\n");
    const repairTurn = await completeTurn(live, writeSystem, repairUser, { openai: [], anthropic: [] }, signal);
    round += 1;
    billedInput += repairTurn.inputTokens;
    billedOutput += repairTurn.outputTokens;
    recordTurn(rounds, repairTurn, countTokens(writeSystem) + countTokens(question));
    emit({
      type: "llm_round",
      engine: "codemode",
      round,
      purpose: "Repair the orchestration script after a sandbox error",
      inputTokens: repairTurn.inputTokens,
      outputTokens: repairTurn.outputTokens,
      contextFillPct: contextFillPct(repairTurn.inputTokens),
    });
    script = stripFences(repairTurn.text);
    sandbox = await runGeneratedScript(script, emit, signal);
    measuredExecMs += sandbox.latencyMs;
  }

  if (!sandbox.ok) {
    emit({ type: "engine_error", engine: "codemode", error: sandbox.error ?? "Sandbox failed" });
    throw new Error(sandbox.error ?? "Sandbox failed");
  }
  emit({
    type: "sandbox_done",
    engine: "codemode",
    latencyMs: sandbox.latencyMs,
    resultTokens: countTokens(sandbox.result),
  });

  const outputTokens = countTokens(sandbox.result);
  const metrics: EngineMetrics = {
    engine: "codemode",
    roundTrips: round,
    toolCalls: 1,
    tokens: {
      schemas: stubTokens,
      intermediate: 0,
      output: outputTokens,
      total: stubTokens + outputTokens,
    },
    billedInputTokens: billedInput,
    billedOutputTokens: billedOutput,
    latencyMs: Date.now() - started,
    modeledLlmMs: Date.now() - started - measuredExecMs,
    measuredExecMs,
    estimatedCostUsd: estimateUncachedCostUsd(rounds, model),
    estimatedCostUsdCached: estimateCachedCostUsd(rounds, model),
    pricingModel: model,
    cachedInputTokens: modeledCachedInputTokens(rounds, model),
    contextWindowTokens: billedInput,
    contextFillPct: contextFillPct(billedInput),
  };
  emit({ type: "engine_final", engine: "codemode", result: sandbox.result, metrics });
  return { result: sandbox.result, metrics, script, stdout: sandbox.stdout };
}

async function runGeneratedScript(
  script: string,
  emit: Emit,
  signal?: AbortSignal,
) {
  emit({ type: "sandbox_start", engine: "codemode", scriptPreview: (script || "(empty script)").slice(0, 240) });
  if (!script.trim()) {
    return { ok: false, result: null, stdout: [] as string[], error: "Model returned an empty script.", latencyMs: 0, timedOut: false };
  }
  const sandbox = await runInSandbox(script, {
    onLog: (line) => emit({ type: "sandbox_log", engine: "codemode", line }),
    signal,
  });
  if (sandbox.ok && (sandbox.result === null || sandbox.result === undefined)) {
    return {
      ...sandbox,
      ok: false,
      error:
        "Sandbox returned null. The script already runs inside an async function body and must end with return <finalAnswer>; do not wrap it in an unreturned async IIFE.",
    };
  }
  return sandbox;
}

function parseMaybeJson(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export function stripFences(text: string): string {
  return text.replace(/^```(?:javascript|js|ts)?\s*/i, "").replace(/```$/i, "").trim();
}
