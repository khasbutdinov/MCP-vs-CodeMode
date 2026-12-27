import { randomInt } from "node:crypto";
import { methods, model, price, SCENARIOS, type Method } from "./contract";
import type { Measurement, Pair } from "./run";
import plan from "../plan.json";
import { HARD, isHard } from "./hard";
import { MEDIUM, isMedium } from "./medium";

export type Phase = "pilot" | "main" | "hard" | "medium";
export const tasksFor = (phase: Phase) => (phase === "medium" ? MEDIUM : phase === "hard" ? HARD : SCENARIOS);
function suiteOf(id?: string) {
  return id && isMedium(id) ? "medium" : id && isHard(id) ? "hard" : "pilot";
}
export type Slot = Pick<Pair, "scenarioId" | "order">;
export function schedule(phase: Phase): Slot[] {
  // Each medium task occupies every position once and starts twice with each method.
  if (phase === "medium")
    return [
      [0, 1, 2, 3],
      [1, 0, 3, 2],
      [2, 3, 0, 1],
      [3, 2, 1, 0],
    ].flatMap((round) =>
      round.map((i, j): Slot => ({ scenarioId: MEDIUM[i].id, order: j === 0 || j === 3 ? "AB" : "BA" })),
    );
  const count =
    phase === "main" ? plan.proposedRuns.mainPairsPerScenario : plan.proposedRuns.pilotPairsPerScenario;
  const tasks = tasksFor(phase);
  return tasks.flatMap(({ id }, i) => {
    const slots: Slot[] = Array.from({ length: count }, (_, j) => ({
      scenarioId: id,
      order: (i + j) % 2 ? "BA" : "AB",
    }));
    for (let k = slots.length - 1; k > 0; k--) {
      const j = randomInt(k + 1);
      [slots[k], slots[j]] = [slots[j], slots[k]];
    }
    return slots;
  });
}

function median(numbers: number[]) {
  const sorted = numbers.slice().sort((a, b) => a - b);
  const i = Math.floor(sorted.length / 2);
  return !sorted.length ? null : sorted.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2;
}
function usage(m: Measurement) {
  return m.billedInputTokens === null || m.billedOutputTokens === null
    ? null
    : m.billedInputTokens + m.billedOutputTokens;
}
function stats(pairs: Pair[], method: Method) {
  const other = method === "directMcp" ? "a2aMcp" : "directMcp";
  const rows = pairs.map((p) => p.measurements[method]);
  const matches = rows.filter((m) => m.match).length;
  const tokens = rows.map(usage).filter((n): n is number => n !== null);
  const complete = tokens.length === rows.length && rows.length > 0;
  const sum = (fn: (m: Measurement) => number) => rows.reduce((acc, m) => acc + fn(m), 0);
  const input = complete ? sum((m) => m.billedInputTokens ?? 0) : null;
  const output = complete ? sum((m) => m.billedOutputTokens ?? 0) : null;
  const failures: Record<string, number> = {};
  for (const { error } of rows) if (error) failures[error] = (failures[error] ?? 0) + 1;
  const diagnostic = (field: "rankOrder" | "slackEvidence") => ({
    passed: rows.filter((m) => m[field]).length,
    checked: rows.filter((m) => m[field] !== null).length,
  });
  return {
    attempts: rows.length,
    matches,
    accuracy: rows.length ? matches / rows.length : null,
    medianMs: median(rows.map((m) => m.latencyMs)),
    faster: pairs.filter((p) => p.measurements[method].latencyMs < p.measurements[other].latencyMs).length,
    fewerTokens: pairs.filter((p) => {
      const a = usage(p.measurements[method]),
        b = usage(p.measurements[other]);
      return a !== null && b !== null && a < b;
    }).length,
    modelCalls: sum((m) => m.modelCalls),
    mcpCalls: sum((m) => m.mcpCalls),
    a2aCalls: sum((m) => m.a2aCalls),
    errors: rows.filter((m) => m.error).length,
    failures,
    missingUsage: rows.filter((m) => m.mode === "live" && usage(m) === null).length,
    rankOrder: diagnostic("rankOrder"),
    slackEvidence: diagnostic("slackEvidence"),
    billedInputTokens: input,
    billedOutputTokens: output,
    medianTokens: complete ? median(tokens) : null,
    tokensPerMatch: input !== null && output !== null && matches ? (input + output) / matches : null,
    listUsd: input !== null && output !== null ? price(input, output) : null,
  };
}
function compare(pairs: Pair[]) {
  const outcome = { both: 0, onlyA: 0, onlyB: 0, neither: 0 };
  for (const {
    measurements: { directMcp: a, a2aMcp: b },
  } of pairs)
    outcome[a.match ? (b.match ? "both" : "onlyA") : b.match ? "onlyB" : "neither"]++;
  return {
    pairs: pairs.length,
    outcome,
    directMcp: stats(pairs, "directMcp"),
    a2aMcp: stats(pairs, "a2aMcp"),
  };
}
export function report(pairs: Pair[], phase: Phase = suiteOf(pairs[0]?.scenarioId)) {
  const suite = phase === "main" ? "pilot" : phase;
  if (pairs.some((p) => suiteOf(p.scenarioId) !== suite)) throw Error("Cannot combine different task suites");
  const tasks = tasksFor(phase);
  return {
    ...compare(pairs),
    attempts: pairs.length * 2,
    exclusions: [],
    scenarios: tasks.map(({ id }) => ({
      scenarioId: id,
      ...compare(pairs.filter((p) => p.scenarioId === id)),
    })),
  };
}

export function checkSchedule(pairs: Pair[], phase: Phase) {
  const key = ({ scenarioId, order }: Slot) => `${scenarioId}/${order}`;
  if (
    phase === "medium" &&
    (pairs.map(key).join() !== schedule(phase).map(key).join() ||
      pairs.some((p, i) => i > 0 && p.capturedAt <= pairs[i - 1].capturedAt))
  )
    throw Error("Incomplete, out-of-order or unbalanced medium schedule");
  if (pairs.map(key).sort().join() !== schedule(phase).map(key).sort().join())
    throw Error(`Incomplete or unbalanced ${phase}`);
  const seen = new Set<string>();
  for (const pair of pairs) {
    const at = pair.capturedAt;
    if (seen.has(at) || new Date(at).toISOString() !== at) throw Error("Invalid or duplicate UTC timestamp");
    seen.add(at);
    for (const method of methods) {
      const m = pair.measurements[method];
      const calls = m.trace.filter((s) => s.kind === "model");
      if (
        m.mode !== "live" ||
        !m.modelCalls ||
        !usage(m) ||
        m.error === "model_mismatch" ||
        m.modelCalls !== calls.length ||
        calls.some((s) => !s.usage) ||
        calls.reduce((n, s) => n + (s.usage?.input ?? 0), 0) !== m.billedInputTokens ||
        calls.reduce((n, s) => n + (s.usage?.output ?? 0), 0) !== m.billedOutputTokens ||
        ![m.billedInputTokens, m.billedOutputTokens, m.latencyMs].every(
          (n) => n !== null && Number.isSafeInteger(n) && n >= 0,
        ) ||
        typeof m.match !== "boolean" ||
        (m.error && m.match)
      )
        throw Error("Unresolved measurement. Review the incident log.");
    }
  }
}

export function paired(phase: Phase, pairs: Pair[]) {
  if (phase !== "main") throw Error("Only measured main runs can be exported");
  checkSchedule(pairs, phase);
  const clean = ({ billedInputTokens, billedOutputTokens, latencyMs, match }: Measurement) => ({
    billedInputTokens,
    billedOutputTokens,
    latencyMs,
    match,
  });
  return {
    provider: "openai",
    model,
    runs: pairs.map(({ scenarioId, capturedAt, measurements }) => ({
      scenarioId,
      capturedAt,
      measurements: { directMcp: clean(measurements.directMcp), a2aMcp: clean(measurements.a2aMcp) },
    })),
  };
}

export function uniqueTime(previous: number) {
  return Math.max(Date.now(), previous + 1);
}
