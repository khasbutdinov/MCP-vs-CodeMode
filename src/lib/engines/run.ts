import { liveModeIgnoresClientScript } from "../benchmark-request";
import { publicErrorMessage } from "../errors";
import { redactSecrets } from "../llm/config";
import { getScenario } from "../scenarios/catalog";
import { getDefaultScript } from "../scenarios/scripts";
import type { LiveLlmConfig, ScenarioId, StreamEvent } from "../types";
import { runClassicBuiltin } from "./classic";
import { runCodeModeBuiltin } from "./codemode";
import { compareEngines } from "./compare";
import { runClassicLive, runCodeModeLive } from "../llm/live";

type Emit = (event: StreamEvent) => void;

function safeEngineError(reason: unknown, live?: LiveLlmConfig | null): string {
  const message = publicErrorMessage(reason, "Engine failed.");
  return redactSecrets(message, live?.apiKey);
}

export async function runBenchmark(options: {
  scenarioId: ScenarioId;
  emit: Emit;
  live?: LiveLlmConfig | null;
  script?: string;
  signal?: AbortSignal;
}) {
  const scenario = getScenario(options.scenarioId);
  if (!scenario) throw new Error("Unknown scenario");

  options.emit({
    type: "run_started",
    scenarioId: scenario.id,
    mode: options.live ? "live" : "builtin",
    startedAt: new Date().toISOString(),
  });

  const scriptOverride = liveModeIgnoresClientScript(Boolean(options.live), options.script);

  const classicPromise = options.live
    ? runClassicLive(scenario.id, scenario.question, options.live, options.emit, options.signal)
    : runClassicBuiltin(scenario.id, scenario.question, options.emit);

  const codePromise = options.live
    ? runCodeModeLive(scenario.id, scenario.question, options.live, options.emit, undefined, options.signal)
    : runCodeModeBuiltin(scenario.id, scenario.question, options.emit, scriptOverride, options.signal);

  const [classicSettled, codeSettled] = await Promise.allSettled([classicPromise, codePromise]);

  if (classicSettled.status === "rejected") {
    options.emit({
      type: "engine_error",
      engine: "classic",
      error: safeEngineError(classicSettled.reason, options.live),
    });
  }
  if (codeSettled.status === "rejected") {
    options.emit({
      type: "engine_error",
      engine: "codemode",
      error: safeEngineError(codeSettled.reason, options.live),
    });
  }

  const classic = classicSettled.status === "fulfilled" ? classicSettled.value : null;
  const codeMode = codeSettled.status === "fulfilled" ? codeSettled.value : null;

  if (!classic || !codeMode) {
    options.emit({ type: "run_error", error: "One or both engines failed." });
    return;
  }

  const comparison = compareEngines(classic.metrics, codeMode.metrics, classic.result, codeMode.result);
  options.emit({
    type: "run_complete",
    comparison,
    classic: classic.metrics,
    codeMode: codeMode.metrics,
    classicResult: classic.result,
    codeModeResult: codeMode.result,
    script: "script" in codeMode ? String(codeMode.script) : options.script ?? getDefaultScript(scenario.id),
  });
}
