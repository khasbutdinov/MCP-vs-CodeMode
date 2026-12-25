import type { ComparisonMetrics, EngineMetrics } from "../types";
import { canonicalAnswer } from "./synthesize";

function perThousand(cost: number): number {
  return Math.round(cost * 1000 * 10000) / 10000;
}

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
    classicCostPerThousandUsd: perThousand(classic.estimatedCostUsd),
    codeModeCostPerThousandUsd: perThousand(codeMode.estimatedCostUsd),
    classicCostPerThousandUsdCached: perThousand(classic.estimatedCostUsdCached),
    codeModeCostPerThousandUsdCached: perThousand(codeMode.estimatedCostUsdCached),
    pricingModel: classic.pricingModel,
    answersMatch: canonicalAnswer(classicResult) === canonicalAnswer(codeModeResult),
  };
}
