import {
  facts,
  failureCode,
  Failure,
  inputFor,
  limits,
  NAMESPACES,
  SCENARIOS,
  type Call,
  type Exchange,
  type Input,
  type Method,
  type Namespace,
  type Obj,
  type Provider,
  type Role,
  type ScenarioId,
  type Usage,
} from "./contract";
import type { Network, Wire } from "./network";
import { mismatchedFields, score } from "./score";
import { HARD, isHard } from "./hard";

export type Span = {
  id: number;
  parent?: number;
  actor: Role;
  name: string;
  kind: "model" | "script" | "mcp" | "a2a";
  startMs: number;
  durationMs: number;
  wire?: Wire;
  records?: number;
  ids?: string[];
  error?: string;
  usage?: Usage;
  maxOutput?: number;
  finalOnly?: boolean;
  demoFacts?: Obj[];
};
export type Measurement = Awaited<ReturnType<typeof run>>;
export type Pair = {
  scenarioId: ScenarioId;
  capturedAt: string;
  order: "AB" | "BA";
  measurements: Record<Method, Measurement>;
};

function pool(size: number) {
  const queue: (() => void)[] = [];
  return async function slot<T>(work: () => Promise<T>) {
    if (size > 0) size--;
    else await new Promise<void>((resolve) => queue.push(resolve));
    try {
      return await work();
    } finally {
      const next = queue.shift();
      if (next) next();
      else size++;
    }
  };
}

function previewIds(value: unknown) {
  const rows = (Array.isArray(value) ? value : [value]) as Obj[];
  return rows
    .slice(0, 4)
    .map((row) =>
      String(
        row.recordId ??
          row.id ??
          row.identifier ??
          row.ts ??
          row.number ??
          row.account_slug ??
          row.sha ??
          row.name ??
          "",
      ),
    );
}

export async function run(net: Network, provider: Provider, id: ScenarioId, method: Method, budget = limits) {
  const start = performance.now();
  const elapsed = () => +(performance.now() - start).toFixed(3);
  const controller = new AbortController();
  const { signal } = controller;
  const timeout = new Failure("timeout");
  const timer = setTimeout(() => controller.abort(timeout), budget.timeoutMs);
  const leaf = pool(budget.parallel);
  const dispatch = pool(budget.parallel);
  const trace: Span[] = [];
  const spent = { input: 0, output: 0 };
  const reserved = { input: 0, output: 0 };
  const inFlight = new Set<Promise<void>>();
  const live = provider.mode === "live";
  let turns = 0,
    calls = 0;
  function check() {
    signal.throwIfAborted();
    if (elapsed() >= budget.timeoutMs) throw timeout;
  }
  async function span<T>(
    kind: Span["kind"],
    actor: Role,
    name: string,
    parent: number | undefined,
    fn: (event: Span) => Promise<T>,
  ) {
    check();
    const event: Span = {
      kind,
      actor,
      name,
      parent,
      id: trace.length + 1,
      startMs: elapsed(),
      durationMs: 0,
    };
    trace.push(event);
    try {
      return await fn(event);
    } catch (e) {
      event.error = failureCode(signal.reason ?? e);
      throw signal.reason ?? e;
    } finally {
      event.durationMs = +(elapsed() - event.startMs).toFixed(3);
    }
  }
  function toolsFor(role: Role) {
    if (role === "coordinator") return net.delegates;
    return role === "direct" ? net.tools : net.tools.filter((t) => t.name.startsWith(`${role}.`));
  }

  async function execute(role: Role, input: Input, { name, args }: Call, parent?: number) {
    if (!toolsFor(role).some((tool) => tool.name === name)) throw new Failure("forbidden_tool");
    if (calls >= budget.toolCalls) throw new Failure("tool_limit");
    calls++;
    if (role === "coordinator") {
      if (typeof args.task !== "string" || !args.task.trim()) throw new Failure("invalid_task");
      const ns = name as Namespace;
      const message = { ...input, task: args.task };
      return dispatch(() =>
        span("a2a", role, ns, parent, async (event) => {
          const wire = { method: "" };
          event.wire = wire;
          const reply = await net.send(
            ns,
            message,
            async (body) => facts(await agent(ns, body, event.id)),
            wire,
            signal,
          );
          event.records = reply.facts.length;
          if (!live) {
            event.ids = previewIds(reply.facts);
            // Show one compact example per source tool, never a live response.
            const seen = new Set<unknown>();
            event.demoFacts = reply.facts.filter((fact) => {
              if (seen.has(fact.source)) return false;
              seen.add(fact.source);
              return true;
            });
          }
          return reply;
        }),
      );
    }
    return leaf(() =>
      span("mcp", role, name, parent, async (event) => {
        const wire = { method: "" };
        event.wire = wire;
        const value = await net.call(name, args, wire, signal);
        event.records = Array.isArray(value) ? value.length : 1;
        if (!live) event.ids = previewIds(value);
        return value;
      }),
    );
  }

  async function agent(role: Role, input: Input, parent?: number): Promise<Obj> {
    const history: Exchange[] = [];
    const tools = toolsFor(role);
    const worker = role !== "direct" && role !== "coordinator";
    while (true) {
      const turn = await leaf(async () => {
        check();
        // An in-flight reservation may be released almost entirely. Queue the
        // next request instead of silently shortening it because it arrived last.
        while (inFlight.size && budget.output - spent.output - reserved.output < budget.perResponse) {
          await Promise.race(inFlight);
          check();
        }
        // Keep the final model request available for the top-level answer.
        const maxTurns = budget.turns - Number(live && worker);
        if (turns >= maxTurns) throw new Failure("turn_limit");
        const finalOnly = live && (turns === maxTurns - 1 || calls >= budget.toolCalls);
        const request = provider.prepare({ role, input, tools: finalOnly ? [] : tools, history });
        const estimate = request.estimatedInput;
        const maxOutput = Math.min(budget.perResponse, budget.output - spent.output - reserved.output);
        if (spent.input + reserved.input + estimate > budget.input || maxOutput < 1)
          throw new Failure("token_limit");
        turns++;
        // Reserve before yielding to other specialists. Only provider-reported
        // usage enters the measurement, even if the answer later fails to parse.
        reserved.input += estimate;
        reserved.output += maxOutput;
        let release!: () => void;
        const pending = new Promise<void>((resolve) => {
          release = resolve;
        });
        inFlight.add(pending);
        try {
          return await span(
            live ? "model" : "script",
            role,
            history.length ? "continue" : "start",
            parent,
            async (event) => {
              if (live) event.maxOutput = maxOutput;
              if (finalOnly) event.finalOnly = true;
              const result = await request.execute(signal, maxOutput, (usage) => {
                if (
                  event.usage ||
                  ![usage.input, usage.output].every((n) => Number.isSafeInteger(n) && n >= 0) ||
                  usage.input + usage.output === 0
                )
                  throw new Failure("missing_usage");
                event.usage = usage;
                spent.input += usage.input;
                spent.output += usage.output;
                if (spent.input > budget.input || spent.output > budget.output)
                  throw new Failure("token_limit");
              });
              if (live && !event.usage) throw new Failure("missing_usage");
              if (finalOnly && "calls" in result) throw new Failure("forbidden_tool");
              event.name =
                "calls" in result
                  ? "request"
                  : role === "direct" || role === "coordinator"
                    ? "answer"
                    : "facts";
              return result;
            },
          );
        } finally {
          reserved.input -= estimate;
          reserved.output -= maxOutput;
          inFlight.delete(pending);
          release();
        }
      });
      check();
      if ("answer" in turn) return turn.answer;
      if (!turn.calls.length) throw new Failure("empty_turn");
      const batch = await Promise.allSettled(turn.calls.map((call) => execute(role, input, call, parent)));
      const results = batch.map((r) => {
        if (r.status === "fulfilled") return r.value;
        if (!live || signal.aborted || !(r.reason instanceof Failure)) throw r.reason;
        // Keep successful siblings and let the caller correct a rejected action
        // on a normal, metered turn. Never replay a request automatically.
        switch (r.reason.message) {
          case "invalid_tool_arguments":
            return {
              error: "invalid_tool_arguments",
              guidance:
                "Use only declared parameters with their specified types. Omit unused optional parameters.",
            };
          case "tool_error":
            return { error: "tool_error", guidance: "Check the resource identifier and the tool schema." };
          case "tool_limit":
            return { error: "tool_limit" };
          case "turn_limit":
            if (role === "coordinator" && turns === budget.turns - 1) return { error: "turn_limit" };
        }
        throw r.reason;
      });
      history.push({ calls: turn.calls, results });
    }
  }

  let answer: Obj | undefined;
  let error: string | null = null;
  try {
    const result = await agent(method === "directMcp" ? "direct" : "coordinator", inputFor(id));
    check();
    answer = result;
  } catch (e) {
    error = failureCode(signal.reason ?? e);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
  const latencyMs = Math.round(elapsed());
  const modelCalls = trace.filter((s) => s.kind === "model");
  const complete = live && modelCalls.length > 0 && modelCalls.every((s) => s.usage);
  const mcp = trace.filter((s) => s.kind === "mcp");
  const a2a = trace.filter((s) => s.kind === "a2a");
  const used = new Set(mcp.filter((s) => !s.error).map((s) => s.name.split(".")[0]));
  const expected =
    (isHard(id) ? HARD : SCENARIOS).find((s) => s.id === id)?.systems.map((s) => s.toLowerCase()) ?? [];
  const coverage = NAMESPACES.filter((ns) => used.has(ns));
  return {
    mode: provider.mode,
    latencyMs,
    error,
    trace,
    coverage,
    missingSystems: expected.filter((ns) => !used.has(ns)),
    modelCalls: modelCalls.length,
    mcpCalls: mcp.length,
    a2aCalls: a2a.length,
    billedInputTokens: complete ? spent.input : null,
    billedOutputTokens: complete ? spent.output : null,
    ...(answer ? score(id, answer) : { match: false, rankOrder: null, slackEvidence: null }),
    ...(live && answer ? { mismatchedFields: mismatchedFields(id, answer) } : {}),
    // Only the synthetic demo has a viewable answer. Never log live content.
    ...(!live && answer ? { demoAnswer: answer } : {}),
  };
}

export async function runPair(
  net: Network,
  provider: Provider,
  scenarioId: ScenarioId,
  order: Pair["order"],
  capturedAt = new Date().toISOString(),
  onRun?: (key: Method, item: Measurement) => void,
  budget = limits,
): Promise<Pair> {
  const measurements = {} as Pair["measurements"];
  for (const key of order) {
    const method = key === "A" ? "directMcp" : "a2aMcp";
    measurements[method] = await run(net, provider, scenarioId, method, budget);
    onRun?.(method, measurements[method]);
  }
  return { scenarioId, capturedAt, order, measurements };
}
