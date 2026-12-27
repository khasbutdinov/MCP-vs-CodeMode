import { getGroundTruth, projectStructuredAnswer } from "../scenarios/ground-truth";
import type { ComparisonMetrics, EngineMetrics, ScenarioId } from "../types";

/** Absolute tolerance for currency amounts, rates, and other non-integer numbers. */
export const FLOAT_TOLERANCE = 1e-2;

const NUMERIC_STRING = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

function perThousand(cost: number): number {
  return Math.round(cost * 1000 * 10000) / 10000;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizeString(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function asFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!NUMERIC_STRING.test(trimmed)) return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function numbersEqual(left: number, right: number): boolean {
  if (Object.is(left, right) || left === right) return true;
  if (Number.isInteger(left) && Number.isInteger(right)) return left === right;
  return Math.abs(left - right) <= FLOAT_TOLERANCE;
}

function canonicalSortKey(value: unknown): string {
  return JSON.stringify(canonicalizeAnswer(value));
}

/**
 * Recursively normalize an answer for structural comparison:
 * sorted object keys, trimmed strings, numeric coercion, and
 * arrays ordered by canonical element form.
 */
export function canonicalizeAnswer(value: unknown): unknown {
  const numeric = asFiniteNumber(value);
  if (numeric !== null && (typeof value === "number" || typeof value === "string")) {
    if (Number.isInteger(numeric)) return numeric;
    return Math.round(numeric / FLOAT_TOLERANCE) * FLOAT_TOLERANCE;
  }
  if (typeof value === "string") return normalizeString(value);
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeAnswer(item)).sort((a, b) => canonicalSortKey(a).localeCompare(canonicalSortKey(b)));
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = canonicalizeAnswer(value[key]);
    }
    return out;
  }
  return value;
}

export function canonicalAnswer(value: unknown): string {
  return JSON.stringify(canonicalizeAnswer(value));
}

/**
 * Drop a top-level free-text `summary` before structural comparison.
 * Nested `summary` keys, if any, stay in the comparison. Structured fields
 * (arrays, objects, numbers, IDs, booleans, counts) are never stripped.
 */
export function withoutProseSummary(value: unknown): unknown {
  if (!isPlainObject(value) || !("summary" in value)) return value;
  const rest: Record<string, unknown> = {};
  for (const [key, nested] of Object.entries(value)) {
    if (key === "summary") continue;
    rest[key] = nested;
  }
  return rest;
}

/**
 * Structural equality for Classic vs Code Mode answers.
 * Key order, incidental whitespace, equivalent numeric forms, small float
 * drift, and non-deterministic array order do not count as mismatches.
 * Top-level prose `summary` strings are ignored: they are free-text
 * narration, not scored data. Missing or extra items, wrong totals, and
 * real value differences in structured fields still fail.
 */
export function answersEqual(left: unknown, right: unknown): boolean {
  return structuredAnswersEqual(withoutProseSummary(left), withoutProseSummary(right));
}

function structuredAnswersEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true;

  const leftNum = asFiniteNumber(left);
  const rightNum = asFiniteNumber(right);
  const leftIsNumeric = leftNum !== null && (typeof left === "number" || typeof left === "string");
  const rightIsNumeric = rightNum !== null && (typeof right === "number" || typeof right === "string");
  if (leftIsNumeric && rightIsNumeric) {
    return numbersEqual(leftNum, rightNum);
  }

  if (typeof left === "string" && typeof right === "string") {
    return normalizeString(left) === normalizeString(right);
  }

  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) return false;
    const used = right.map(() => false);
    for (const item of left) {
      const index = right.findIndex((candidate, i) => !used[i] && structuredAnswersEqual(item, candidate));
      if (index === -1) return false;
      used[index] = true;
    }
    return true;
  }

  if (isPlainObject(left) && isPlainObject(right)) {
    const leftKeys = Object.keys(left).sort();
    const rightKeys = Object.keys(right).sort();
    if (leftKeys.length !== rightKeys.length) return false;
    for (let i = 0; i < leftKeys.length; i++) {
      const key = leftKeys[i]!;
      if (key !== rightKeys[i]) return false;
      if (!structuredAnswersEqual(left[key], right[key])) return false;
    }
    return true;
  }

  return left === right;
}

/** True when `result` matches the scenario ground truth on structured fields. */
export function matchesGroundTruth(scenarioId: ScenarioId, result: unknown): boolean {
  return answersEqual(projectStructuredAnswer(scenarioId, result), getGroundTruth(scenarioId));
}

export function compareEngines(
  classic: EngineMetrics,
  codeMode: EngineMetrics,
  classicResult: unknown,
  codeModeResult: unknown,
  scenarioId?: ScenarioId,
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
    answersMatch: answersEqual(classicResult, codeModeResult),
    classicMatchesGroundTruth: scenarioId ? matchesGroundTruth(scenarioId, classicResult) : false,
    codeModeMatchesGroundTruth: scenarioId ? matchesGroundTruth(scenarioId, codeModeResult) : false,
  };
}
