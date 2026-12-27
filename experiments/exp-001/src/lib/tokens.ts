import { encode } from "gpt-tokenizer";
import {
  BUILTIN_PRICING_MODEL,
  estimateUncachedCostUsd,
  type BilledRound,
  type PricingModelId,
} from "./pricing";

export const CONTEXT_WINDOW = 128_000;

export function stringifyForTokens(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function countTokens(value: unknown): number {
  const text = stringifyForTokens(value);
  if (!text) return 0;
  return encode(text).length;
}

export function contextFillPct(tokens: number): number {
  return Math.min(100, Math.round((tokens / CONTEXT_WINDOW) * 1000) / 10);
}

export function previewJson(value: unknown, maxChars = 2400): string {
  const text = stringifyForTokens(value);
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}…`;
}

/** Uncached list-price estimate for a single pair of token totals. */
export function estimateCostUsd(
  inputTokens: number,
  outputTokens: number,
  model: PricingModelId = BUILTIN_PRICING_MODEL,
): number {
  const round: BilledRound = {
    inputTokens,
    outputTokens,
    cacheablePrefixTokens: 0,
  };
  return estimateUncachedCostUsd([round], model);
}

export function modeledLlmLatencyMs(roundTrips: number, billedInputTokens: number): number {
  const perTrip = 420;
  const ingest = billedInputTokens * 0.008;
  return Math.round(roundTrips * perTrip + ingest);
}
