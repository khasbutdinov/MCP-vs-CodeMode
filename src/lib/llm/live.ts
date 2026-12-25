import { runInSandbox } from "../sandbox/run";
import { getScenario } from "../scenarios/catalog";
import { getDefaultScript } from "../scenarios/scripts";
import {
  contextFillPct,
  countTokens,
  estimateCostUsd,
  modeledLlmLatencyMs,
  previewJson,
} from "../tokens";
import { discoverTools } from "../tools/discover";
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
} from "./providers";

type Emit = (event: StreamEvent) => void;

const MAX_CLASSIC_ROUNDS = 16;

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

  const system =
    "You are a Classic MCP agent. Use the provided tools one or more at a time. After you have enough evidence, reply with a single JSON object and no markdown.";
  let billedInput = 0;
  let billedOutput = 0;
  let toolCalls = 0;
  let intermediate = 0;
  let round = 0;
  let measuredExecMs = 0;
  const started = Date.now();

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
    emit({
      type: "llm_round",
      engine: "classic",
      round,
      purpose: turn.toolCalls.length ? "Model requested tool calls" : "Model produced a final answer",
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

    const toolResultsAnthropic: unknown[] = [];
    for (const call of turn.toolCalls) {
      emit({
        type: "tool_call",
        engine: "classic",
        round,
        name: call.name,
        args: call.arguments,
        callTokens: countTokens(call),
      });
      const t0 = Date.now();
      const outcome = executeTool(call.name, call.arguments);
      measuredExecMs += Date.now() - t0;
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
    estimatedCostUsd: estimateCostUsd(billedInput, billedOutput),
    contextWindowTokens: billedInput,
    contextFillPct: contextFillPct(billedInput),
  };
  emit({ type: "engine_final", engine: "classic", result, metrics });
  return { result, metrics };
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

  const discoverSystem =
    "Call discover_tools with a focused query for this task. Do not answer the question yet.";
  const discoverTurn =
    live.provider === "openai"
      ? await completeOpenAI({
          apiKey: live.apiKey,
          messages: [
            { role: "system", content: discoverSystem },
            { role: "user", content: question },
          ],
          tools: openaiDiscoverTools(),
          signal,
        })
      : await completeAnthropic({
          apiKey: live.apiKey,
          system: discoverSystem,
          messages: [{ role: "user", content: question }],
          tools: anthropicDiscoverTools(),
          signal,
        });
  billedInput += discoverTurn.inputTokens;
  billedOutput += discoverTurn.outputTokens;
  emit({
    type: "llm_round",
    engine: "codemode",
    round: 1,
    purpose: "Discover a small set of typed SDK stubs",
    inputTokens: discoverTurn.inputTokens,
    outputTokens: discoverTurn.outputTokens,
    contextFillPct: contextFillPct(discoverTurn.inputTokens),
  });

  const queryArg =
    discoverTurn.toolCalls[0] && typeof discoverTurn.toolCalls[0].arguments === "object"
      ? String((discoverTurn.toolCalls[0].arguments as { query?: string }).query ?? scenario.discoverQuery)
      : scenario.discoverQuery;
  const tDiscover = Date.now();
  const discovered = discoverTools(queryArg, 5);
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

  let script = scriptOverride;
  if (!script) {
    const stubText = discovered.map((d) => d.stub).join("\n\n");
    const writeSystem = `You write one JavaScript async script for a sandbox. Available APIs:\n${stubText}\nNamespaces are objects: await stripe.list_refunds({...}). The script must return the distilled JSON answer. Return only JavaScript, no markdown.`;
    const writeTurn =
      live.provider === "openai"
        ? await completeOpenAI({
            apiKey: live.apiKey,
            messages: [
              { role: "system", content: writeSystem },
              { role: "user", content: question },
            ],
            tools: [],
            signal,
          })
        : await completeAnthropic({
            apiKey: live.apiKey,
            system: writeSystem,
            messages: [{ role: "user", content: question }],
            tools: [],
            signal,
          });
    billedInput += writeTurn.inputTokens;
    billedOutput += writeTurn.outputTokens;
    emit({
      type: "llm_round",
      engine: "codemode",
      round: 2,
      purpose: "Generate the orchestration script",
      inputTokens: writeTurn.inputTokens,
      outputTokens: writeTurn.outputTokens,
      contextFillPct: contextFillPct(writeTurn.inputTokens),
    });
    script = stripFences(writeTurn.text) || getDefaultScript(scenarioId);
  }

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
  emit({
    type: "sandbox_done",
    engine: "codemode",
    latencyMs: sandbox.latencyMs,
    resultTokens: countTokens(sandbox.result),
  });

  const outputTokens = countTokens(sandbox.result);
  const metrics: EngineMetrics = {
    engine: "codemode",
    roundTrips: scriptOverride ? 1 : 2,
    toolCalls: 0,
    tokens: {
      schemas: stubTokens,
      intermediate: 0,
      output: outputTokens,
      total: stubTokens + outputTokens,
    },
    billedInputTokens: billedInput,
    billedOutputTokens: billedOutput,
    latencyMs: Date.now() - started,
    modeledLlmMs: modeledLlmLatencyMs(2, billedInput),
    measuredExecMs,
    estimatedCostUsd: estimateCostUsd(billedInput, billedOutput),
    contextWindowTokens: billedInput,
    contextFillPct: contextFillPct(billedInput),
  };
  emit({ type: "engine_final", engine: "codemode", result: sandbox.result, metrics });
  return { result: sandbox.result, metrics, script, stdout: sandbox.stdout };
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

function stripFences(text: string): string {
  return text.replace(/^```(?:javascript|js|ts)?\s*/i, "").replace(/```$/i, "").trim();
}
