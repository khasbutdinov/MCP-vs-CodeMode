import { encode } from "gpt-tokenizer";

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

/** GPT-4o list prices used only for the public cost estimate. */
export const PRICE_INPUT_PER_MILLION = 2.5;
export const PRICE_OUTPUT_PER_MILLION = 10;

export function estimateCostUsd(inputTokens: number, outputTokens: number): number {
  return (inputTokens / 1_000_000) * PRICE_INPUT_PER_MILLION + (outputTokens / 1_000_000) * PRICE_OUTPUT_PER_MILLION;
}

export function modeledLlmLatencyMs(roundTrips: number, billedInputTokens: number): number {
  const perTrip = 420;
  const ingest = billedInputTokens * 0.008;
  return Math.round(roundTrips * perTrip + ingest);
}
