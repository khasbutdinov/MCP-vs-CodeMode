import { encode } from "gpt-tokenizer";
import { matchesGroundTruth } from "../../exp-001/src/lib/engines/compare";
import { liveScenarioGuidance } from "../../exp-001/src/lib/scenarios/guidance";
import type { ScenarioId } from "../../exp-001/src/lib/types";
import {
  type Call,
  type Context,
  type Exchange,
  Failure,
  failureCode,
  limits,
  type Provider,
  SCENARIOS,
  type Usage,
} from "../../exp-002/src/contract";
import { demo } from "../../exp-002/src/demo";
import { payload } from "../../exp-002/src/live";
import { mismatchedFields } from "../../exp-002/src/score";
import { type Gateway, searchTool } from "./catalog";

export type Mode = "static" | "dynamic";
export type Step = {
  schemas: number;
  elapsedMs: number;
  usage?: Usage;
  proxy?: Usage;
  actions: { name: string; ms: number; query?: string; matches?: string[]; error?: boolean }[];
};
export type Run = {
  mode: Mode;
  id: ScenarioId;
  startedAt: string;
  size: number;
  match: boolean;
  differences?: string[];
  elapsedMs: number;
  error?: string;
  trace: Step[];
  usage: Usage | null;
  proxy: Usage | null;
};
export const topics = SCENARIOS.map(({ id, title, question }) => ({ id, title, question }));
const tick = () => performance.now();
const elapsed = (since: number) => Math.round((tick() - since) * 1000) / 1000;

// This controller is for the offline wiring check only. Resolve the original
// script's data actions with a single keyword query, then refine any misses.
export const control: Provider = {
  mode: "demo",
  prepare(ctx) {
    const history = ctx.history.filter((e) => e.calls[0].name !== searchTool.name);
    const prepared = demo.prepare({ ...ctx, history });
    return {
      estimatedInput: 0,
      async execute(signal, max, account) {
        const turn = await prepared.execute(signal, max, account);
        if ("answer" in turn || !ctx.tools.some((t) => t.name === searchTool.name)) return turn;
        const missing = turn.calls.filter((c) => !ctx.tools.some((t) => t.name === c.name));
        if (!missing.length) return turn;
        const queries = ctx.history.length
          ? missing.map((c) => c.name)
          : [
              missing
                .map((c) =>
                  c.name
                    .split(".")[1]
                    .replace(/^[a-z]+_/, "")
                    .replaceAll("_", " "),
                )
                .join(" "),
            ];
        return {
          calls: queries.map((query, i) => ({
            name: searchTool.name,
            id: `search-${ctx.history.length}-${i}`,
            args: { query },
          })),
        };
      },
    };
  },
};
const tokenCount = (value: unknown) => encode(JSON.stringify(value)).length;

export async function run(gateway: Gateway, provider: Provider, mode: Mode, id: ScenarioId): Promise<Run> {
  const sample = topics.find((q) => q.id === id);
  if (!sample) throw new Failure("unknown_question");
  const live = provider.mode === "live";
  const signal = AbortSignal.timeout(limits.timeoutMs);
  const input = { question: sample.question, rules: liveScenarioGuidance(id) };
  const available = new Set<string>();
  const history: Exchange[] = [];
  const trace: Step[] = [];
  const proxy = live ? null : { input: 0, output: 0 };
  const spent = { input: 0, output: 0, cached: 0 };
  let count = 0;
  let match = false;
  let differences: string[] | undefined;
  let error: string | undefined;
  let timingAdjustment = 0;
  const startedAt = new Date().toISOString();
  const start = tick();
  try {
    for (let round = 1; round <= limits.turns; round++) {
      signal.throwIfAborted();
      const finalOnly = round === limits.turns || count >= limits.toolCalls;
      const tools = finalOnly
        ? []
        : mode === "static"
          ? gateway.tools
          : [searchTool, ...gateway.tools.filter((t) => available.has(t.name))];
      const ctx: Context = { role: "direct", input, history, tools };
      const prepared = provider.prepare(ctx);
      const remainingOutput = Math.min(limits.perResponse, limits.output - spent.output);
      if (prepared.estimatedInput + spent.input > limits.input || remainingOutput <= 0)
        throw new Failure("token_limit");
      const step: Step = { schemas: tools.length, elapsedMs: 0, actions: [] };
      if (proxy) {
        const then = tick();
        step.proxy = { input: tokenCount(payload(ctx)), output: 0 };
        proxy.input += step.proxy.input;
        timingAdjustment += tick() - then;
      }
      trace.push(step);
      const before = tick();
      const turn = await prepared
        .execute(signal, remainingOutput, (usage) => {
          if (
            step.usage ||
            ![usage.input, usage.output].every((n) => Number.isSafeInteger(n) && n >= 0) ||
            !usage.input
          )
            throw new Failure("missing_usage");
          step.usage = usage;
          spent.input += usage.input;
          spent.output += usage.output;
          spent.cached += usage.cached ?? 0;
        })
        .finally(() => {
          step.elapsedMs = elapsed(before);
        });
      signal.throwIfAborted();
      if (live && !step.usage) throw new Failure("missing_usage");
      if (spent.input > limits.input || spent.output > limits.output) throw new Failure("token_limit");
      if (proxy && step.proxy) {
        const then = tick();
        step.proxy.output = tokenCount(turn);
        proxy.output += step.proxy.output;
        timingAdjustment += tick() - then;
      }
      if ("answer" in turn) {
        const then = tick();
        match = matchesGroundTruth(id, turn.answer);
        if (!match) differences = mismatchedFields(id, turn.answer);
        timingAdjustment += tick() - then;
        break;
      }
      const { calls } = turn;
      if (!calls.length || calls.some((c) => !tools.some((t) => t.name === c.name)))
        throw new Failure("forbidden_tool");
      count += calls.length;
      if (count > limits.toolCalls) throw new Failure("tool_limit");
      async function invoke({ name, args }: Call) {
        signal.throwIfAborted();
        const t = tick();
        const action: Step["actions"][number] = { name, ms: 0 };
        step.actions.push(action);
        try {
          if (name === searchTool.name) {
            if (
              typeof args.query !== "string" ||
              !args.query.trim() ||
              args.query.length > 256 ||
              Object.keys(args).length !== 1
            ) {
              action.error = true;
              return { error: "Supply a query of 1 to 256 characters." };
            }
            action.query = args.query;
            action.matches = gateway.search(args.query);
            for (const n of action.matches) available.add(n);
            return { matches: action.matches };
          }
          const response = await gateway.call(name, args, signal);
          if (response.error) action.error = true;
          return response.data;
        } finally {
          action.ms = elapsed(t);
        }
      }
      const results: unknown[] = [];
      for (let i = 0; i < calls.length; i += limits.parallel) {
        results.push(...(await Promise.all(calls.slice(i, i + limits.parallel).map(invoke))));
      }
      history.push({ calls, results });
    }
  } catch (e) {
    error = signal.aborted ? "timeout" : failureCode(e);
  }
  const elapsedMs = elapsed(start + timingAdjustment);
  const usage = live && trace.length && trace.every((s) => s.usage) ? spent : null;
  return {
    size: gateway.tools.length,
    id,
    mode,
    startedAt,
    match,
    differences,
    elapsedMs,
    trace,
    usage,
    proxy,
    ...(error ? { error } : {}),
  };
}
