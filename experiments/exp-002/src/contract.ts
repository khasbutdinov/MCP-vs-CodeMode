import assert from "node:assert/strict";
import { SCENARIOS } from "../../exp-001/src/lib/scenarios/catalog";
import { liveScenarioGuidance } from "../../exp-001/src/lib/scenarios/guidance";
import { allMcpSchemas, NAMESPACES } from "../../exp-001/src/lib/tools/registry";
import type { Namespace, ScenarioId as OriginalId } from "../../exp-001/src/lib/types";
import { HARD, type HardId, hardInput, isHard } from "./hard";
import { MEDIUM, type MediumId, mediumInput, isMedium } from "./medium";
import plan from "../plan.json";

export type { Namespace };
export type ScenarioId = OriginalId | HardId | MediumId;
export const allQuestions = [...SCENARIOS, ...HARD, ...MEDIUM];
export type Method = "directMcp" | "a2aMcp";
export const methods: Method[] = ["directMcp", "a2aMcp"];
export type Role = Namespace | "direct" | "coordinator";
export type Obj = Record<string, unknown>;
export type Input = { question: string; rules: string; task?: string };
export type Tool = { name: string; description?: string; inputSchema: Obj };
export type Call = { id: string; name: string; args: Obj };
export type Exchange = { calls: Call[]; results: unknown[] };
export type Context = { role: Role; input: Input; tools: Tool[]; history: Exchange[] };
export type Turn = { calls: Call[] } | { answer: Obj };
export type Usage = { input: number; output: number; cached?: number };
export type Provider = {
  mode: "demo" | "live";
  prepare(context: Context): {
    estimatedInput: number;
    execute(signal: AbortSignal, maxOutput: number, account: (usage: Usage) => void): Promise<Turn>;
  };
};
export type Facts = { facts: Array<Obj & { recordId: string }> };

export { NAMESPACES, SCENARIOS };
export const schemas = allMcpSchemas();
export const protocol = { mcp: "2025-11-25", a2a: "1.0" };
export const model = "gpt-5.4-mini-2026-03-17";
export const limits = {
  input: 100_000,
  output: 16_000,
  perResponse: 4800,
  timeoutMs: 180_000,
  turns: 20,
  toolCalls: 64,
  parallel: 4,
  attempts: 1,
};
export const price = (input: number, output: number) => (input * 0.75 + output * 4.5) / 1e6;
export const maxRunUsd = price(limits.input, limits.output);

export function verifyPlan() {
  assert.equal(new Set(allQuestions.map((s) => s.id)).size, 12);
  assert.deepEqual(
    SCENARIOS.map(({ id, title, question, systems }) => ({ scenarioId: id, title, question, systems })),
    plan.cases,
  );
  assert.deepEqual(
    methods,
    plan.methods.map((method) => method.key),
  );
  assert.equal(plan.baseline.seed, 20261225);
  assert.deepEqual(Object.keys(plan.toolsByAgent), [...NAMESPACES]);
  for (const ns of NAMESPACES) {
    assert.deepEqual(
      schemas.filter((t) => t.name.startsWith(`${ns}.`)).map((t) => t.name),
      plan.toolsByAgent[ns],
    );
  }
  assert.equal(new Set(schemas.map((t) => t.name)).size, 32);
}

// Keep routing hints and reference answers out of all model inputs.
export function inputFor(id: ScenarioId): Input {
  if (isMedium(id)) return mediumInput(id);
  if (isHard(id)) return hardInput(id);
  const scenario = SCENARIOS.find((s) => s.id === id);
  if (!scenario) throw new Failure("unknown_question");
  const { question } = scenario;
  let rules = liveScenarioGuidance(id);
  if (id === "q4-churn-refund-audit") {
    rules +=
      "\nFor each at-risk account include slackThreads, an array of {channel, thread_ts} references supporting churn risk. This is an additional diagnostic only.";
  }
  return { question, rules };
}

export function object(value: unknown): value is Obj {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
export function facts(value: unknown): Facts {
  if (
    !object(value) ||
    !Array.isArray(value.facts) ||
    !value.facts.every(
      (row) =>
        object(row) &&
        typeof row.recordId === "string" &&
        row.recordId.trim().length > 0 &&
        (row.fields === undefined ||
          (Array.isArray(row.fields) && row.fields.every((field) => typeof field === "string"))),
    )
  ) {
    throw new Failure("invalid_facts");
  }
  return { facts: value.facts };
}

export class Failure extends Error {}
export function failureCode(error: unknown) {
  return error instanceof Failure ? error.message : "transport_error";
}
