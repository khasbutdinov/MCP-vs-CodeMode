import type { ComparisonMetrics, EngineMetrics } from "../types";
import { canonicalAnswer } from "./synthesize";

export function compareEngines(
  classic: EngineMetrics,
  codeMode: EngineMetrics,
  classicResult: unknown,
  codeModeResult: unknown,
): ComparisonMetrics {
  const classicTokens = classic.billedInputTokens + classic.billedOutputTokens;
  const codeTokens = codeMode.billedInputTokens + codeMode.billedOutputTokens;
  const tokensSavedPct = classicTokens === 0 ? 0 : Math.round(((classicTokens - codeTokens) / classicTokens) * 1000) / 10;
  return {
    tokensSavedPct,
    classicRoundTrips: classic.roundTrips,
    codeModeRoundTrips: codeMode.roundTrips,
    classicLatencyMs: classic.latencyMs,
    codeModeLatencyMs: codeMode.latencyMs,
    classicCostPerThousandUsd: Math.round(classic.estimatedCostUsd * 1000 * 100) / 100,
    codeModeCostPerThousandUsd: Math.round(codeMode.estimatedCostUsd * 1000 * 100) / 100,
    answersMatch: canonicalAnswer(classicResult) === canonicalAnswer(codeModeResult),
  };
}
