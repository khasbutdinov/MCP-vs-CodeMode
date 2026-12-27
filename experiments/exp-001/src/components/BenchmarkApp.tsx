"use client";

import { useEffect, useRef, useState } from "react";
import { buildBenchmarkRequestBody } from "@/lib/benchmark-request";
import { isPlausibleApiKey } from "@/lib/llm/config";
import { ANTHROPIC_LIVE_MODEL, BUILTIN_PRICING_MODEL, MODEL_PRICES, OPENAI_LIVE_MODEL } from "@/lib/pricing";
import type {
  ComparisonMetrics,
  EngineId,
  EngineMetrics,
  Scenario,
  StreamEvent,
  TokenBreakdown,
} from "@/lib/types";

type ScenarioPayload = Scenario & { script: string };

type TraceLine = {
  id: string;
  engine: EngineId;
  kind: string;
  title: string;
  detail?: string;
  tokens?: number;
};

type ToolRow = {
  name: string;
  namespace: string;
  description: string;
  tokens: number;
  inputSchema: unknown;
  stub: string;
};

const EMPTY_TOKENS: TokenBreakdown = { schemas: 0, intermediate: 0, output: 0, total: 0 };

function formatMs(ms: number | undefined) {
  if (!ms && ms !== 0) return "—";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function formatUsd(n: number | undefined) {
  if (n === undefined) return "—";
  if (n === 0) return "$0.00";
  if (Math.abs(n) < 0.01) return `$${n.toFixed(4)}`;
  if (Math.abs(n) < 1) return `$${n.toFixed(3)}`;
  return `$${n.toFixed(2)}`;
}

function summarizeArgs(value: unknown): string {
  if (value == null) return "No arguments";
  if (typeof value !== "object") return String(value);
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return "No arguments";
  return entries
    .slice(0, 3)
    .map(([key, item]) => `${key}=${typeof item === "string" ? item : JSON.stringify(item)}`)
    .join(", ");
}

function formatDetail(detail: string): string {
  try {
    return JSON.stringify(JSON.parse(detail), null, 2);
  } catch {
    return detail;
  }
}

export function BenchmarkApp() {
  const [scenarios, setScenarios] = useState<ScenarioPayload[]>([]);
  const [scenarioId, setScenarioId] = useState<string>("q4-churn-refund-audit");
  const [script, setScript] = useState("");
  const [running, setRunning] = useState(false);
  const [sandboxRunning, setSandboxRunning] = useState(false);
  const [traces, setTraces] = useState<TraceLine[]>([]);
  const [classicMetrics, setClassicMetrics] = useState<EngineMetrics | null>(null);
  const [codeMetrics, setCodeMetrics] = useState<EngineMetrics | null>(null);
  const [comparison, setComparison] = useState<ComparisonMetrics | null>(null);
  const [classicResult, setClassicResult] = useState<unknown>(null);
  const [codeResult, setCodeResult] = useState<unknown>(null);
  const [classicFill, setClassicFill] = useState(0);
  const [codeFill, setCodeFill] = useState(0);
  const [classicTokens, setClassicTokens] = useState<TokenBreakdown>(EMPTY_TOKENS);
  const [codeTokens, setCodeTokens] = useState<TokenBreakdown>(EMPTY_TOKENS);
  const [sandboxOut, setSandboxOut] = useState<{ stdout: string[]; result: unknown; error?: string; latencyMs: number } | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [tools, setTools] = useState<ToolRow[]>([]);
  const [schemaTokens, setSchemaTokens] = useState(0);
  const [selectedTool, setSelectedTool] = useState<string | null>(null);
  const [lastDiscovered, setLastDiscovered] = useState<string[]>([]);
  const [provider, setProvider] = useState<"openai" | "anthropic">("openai");
  const [apiKey, setApiKey] = useState("");
  const [liveEnabled, setLiveEnabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const classicTraceRef = useRef<HTMLDivElement>(null);
  const codeTraceRef = useRef<HTMLDivElement>(null);

  const scenario = scenarios.find((s) => s.id === scenarioId);

  useEffect(() => {
    void fetch("/api/scenarios")
      .then((r) => r.json())
      .then((data: { scenarios: ScenarioPayload[] }) => {
        setScenarios(data.scenarios);
        const first = data.scenarios[0];
        if (first) {
          setScenarioId(first.id);
          setScript(first.script);
        }
      })
      .catch(() => setError("Could not load scenarios."));
    void fetch("/api/tools")
      .then((r) => r.json())
      .then((data: { tools: ToolRow[]; schemaTokens: number }) => {
        setTools(data.tools);
        setSchemaTokens(data.schemaTokens);
        setSelectedTool(data.tools[0]?.name ?? null);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    classicTraceRef.current?.scrollTo({ top: classicTraceRef.current.scrollHeight });
    codeTraceRef.current?.scrollTo({ top: codeTraceRef.current.scrollHeight });
  }, [traces]);

  function resetRunState() {
    setTraces([]);
    setClassicMetrics(null);
    setCodeMetrics(null);
    setComparison(null);
    setClassicResult(null);
    setCodeResult(null);
    setClassicFill(0);
    setCodeFill(0);
    setClassicTokens(EMPTY_TOKENS);
    setCodeTokens(EMPTY_TOKENS);
    setLastDiscovered([]);
    setError(null);
  }

  function pushTrace(engine: EngineId, kind: string, title: string, detail?: string, tokens?: number) {
    setTraces((prev) => [...prev, { id: `${engine}-${prev.length}-${kind}`, engine, kind, title, detail, tokens }]);
  }

  function applyEvent(event: StreamEvent) {
    if (event.type === "schemas_loaded") {
      setClassicFill(event.contextFillPct);
      setClassicTokens((t) => ({ ...t, schemas: event.tokens, total: event.tokens }));
      pushTrace("classic", "schemas", `Loaded ${event.toolCount} MCP schemas`, event.preview, event.tokens);
    } else if (event.type === "discover") {
      setCodeFill(event.contextFillPct);
      setCodeTokens((t) => ({ ...t, schemas: event.tokens, total: event.tokens }));
      setLastDiscovered(event.tools.map((t) => t.name));
      pushTrace("codemode", "discover", `discover_tools returned ${event.tools.length} stubs`, event.tools.map((t) => t.name).join(", "), event.tokens);
    } else if (event.type === "llm_round") {
      if (event.engine === "classic") setClassicFill(event.contextFillPct);
      else setCodeFill(event.contextFillPct);
      pushTrace(
        event.engine,
        "round",
        `Round ${event.round}: ${event.purpose}`,
        `${event.inputTokens.toLocaleString()} input tokens, ${event.outputTokens.toLocaleString()} output tokens`,
        event.inputTokens + event.outputTokens,
      );
    } else if (event.type === "tool_call") {
      pushTrace(event.engine, "call", event.name, summarizeArgs(event.args), event.callTokens);
    } else if (event.type === "tool_result") {
      if (event.engine === "classic") {
        setClassicFill(event.contextFillPct);
        setClassicTokens((t) => ({
          ...t,
          intermediate: t.intermediate + event.resultTokens,
          total: t.schemas + t.intermediate + event.resultTokens + t.output,
        }));
      }
      pushTrace(event.engine, "result", event.name, event.preview, event.resultTokens);
    } else if (event.type === "sandbox_start") {
      pushTrace("codemode", "sandbox", "Sandbox started", event.scriptPreview);
    } else if (event.type === "sandbox_log") {
      pushTrace("codemode", "log", event.line);
    } else if (event.type === "sandbox_error") {
      pushTrace("codemode", "sandbox", `Sandbox failed, repair round ${event.repairRound}`, event.error);
    } else if (event.type === "sandbox_done") {
      pushTrace("codemode", "sandbox", `Sandbox finished in ${event.latencyMs} ms`, `${event.resultTokens} distilled tokens`, event.resultTokens);
    } else if (event.type === "engine_final") {
      if (event.engine === "classic") {
        setClassicMetrics(event.metrics);
        setClassicResult(event.result);
        setClassicTokens(event.metrics.tokens);
        setClassicFill(event.metrics.contextFillPct);
      } else {
        setCodeMetrics(event.metrics);
        setCodeResult(event.result);
        setCodeTokens(event.metrics.tokens);
        setCodeFill(event.metrics.contextFillPct);
      }
      pushTrace(event.engine, "final", "Final output", JSON.stringify(event.result), event.metrics.tokens.output);
    } else if (event.type === "engine_error") {
      setError(`${event.engine}: ${event.error}`);
      pushTrace(event.engine, "error", event.error);
    } else if (event.type === "run_complete") {
      setComparison(event.comparison);
      setClassicMetrics(event.classic);
      setCodeMetrics(event.codeMode);
      setClassicResult(event.classicResult);
      setCodeResult(event.codeModeResult);
      if (event.script) setScript(event.script);
    } else if (event.type === "run_error") {
      setError(event.error);
    }
  }

  async function runBenchmark() {
    if (!scenario || running) return;
    resetRunState();
    setRunning(true);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (liveEnabled) {
        if (!isPlausibleApiKey(apiKey)) {
          throw new Error("Enter a valid API key before using live LLM mode.");
        }
        headers["x-llm-provider"] = provider;
        headers["x-llm-key"] = apiKey.trim();
      }
      const res = await fetch("/api/benchmark", {
        method: "POST",
        headers,
        body: JSON.stringify(buildBenchmarkRequestBody(scenario.id)),
      });
      if (!res.ok || !res.body) {
        const text = await res.text();
        throw new Error(text || `Benchmark failed (${res.status})`);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split("\n\n");
        buffer = chunks.pop() ?? "";
        for (const chunk of chunks) {
          const line = chunk.split("\n").find((l) => l.startsWith("data: "));
          if (!line) continue;
          try {
            applyEvent(JSON.parse(line.slice(6)) as StreamEvent);
          } catch {
            throw new Error("Benchmark stream returned a malformed event.");
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Benchmark failed");
    } finally {
      setRunning(false);
    }
  }

  async function rerunSandbox() {
    setSandboxRunning(true);
    setSandboxOut(null);
    try {
      const res = await fetch("/api/sandbox", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ script }),
      });
      const data = (await res.json()) as { stdout?: string[]; result?: unknown; error?: string; latencyMs?: number; ok?: boolean };
      if (!res.ok) {
        setSandboxOut({ stdout: [], result: null, error: data.error ?? `Sandbox failed (${res.status})`, latencyMs: 0 });
        return;
      }
      setSandboxOut({ stdout: data.stdout ?? [], result: data.result ?? null, error: data.error, latencyMs: data.latencyMs ?? 0 });
      if (data.ok) setCodeResult(data.result);
    } catch (err) {
      setSandboxOut({ stdout: [], result: null, error: err instanceof Error ? err.message : "Sandbox failed", latencyMs: 0 });
    } finally {
      setSandboxRunning(false);
    }
  }

  const selected = tools.find((t) => t.name === selectedTool) ?? tools[0];
  const classicBilled = classicMetrics ? classicMetrics.billedInputTokens + classicMetrics.billedOutputTokens : 0;
  const codeBilled = codeMetrics ? codeMetrics.billedInputTokens + codeMetrics.billedOutputTokens : 0;
  const maxBilled = Math.max(classicBilled, codeBilled, 1);
  const maxRounds = Math.max(classicMetrics?.roundTrips ?? 0, codeMetrics?.roundTrips ?? 0, 1);

  return (
    <div className="min-h-screen max-w-full overflow-x-hidden bg-[var(--paper)] text-[var(--ink)]">
      <header className="border-b border-[var(--ink)]">
        <div className="mx-auto flex max-w-[1280px] flex-col gap-4 px-4 py-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl">
            <h1 className="text-[28px] leading-none font-medium tracking-tight sm:text-[40px]">Code Mode vs Classic MCP</h1>
            <p className="mt-3 max-w-2xl text-[15px] leading-6 text-[var(--mute)]">
              Interactive architecture demo. Classic MCP loads every tool schema and keeps intermediate payloads in context. Code Mode discovers a few stubs and runs one sandbox script.
            </p>
            <p className="mt-2 text-[13px] text-[var(--mute)]">
              {liveEnabled && isPlausibleApiKey(apiKey)
                ? `Live LLM Mode (BYOK) using ${provider === "anthropic" ? MODEL_PRICES[ANTHROPIC_LIVE_MODEL].label : MODEL_PRICES[OPENAI_LIVE_MODEL].label}. In-process tool dispatch, not MCP JSON-RPC.`
                : "Built-in Simulation Mode: real 32 handlers and a real sandbox, with modeled LLM turns. No external model is called."}
            </p>
            <p className="mt-2 text-[13px] text-[var(--mute)]">Built by Nayil. AI agents and MCP architecture demo.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              className="min-h-11 border border-[var(--ink)] px-4 text-[14px]"
              onClick={() => setInspectorOpen(true)}
            >
              Inspect 32 tool schemas
            </button>
            <button
              className="min-h-11 border border-[var(--ink)] px-4 text-[14px]"
              onClick={() => setSettingsOpen(true)}
            >
              {liveEnabled && isPlausibleApiKey(apiKey) ? "Live LLM Mode" : "Built-in Simulation"}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-[1280px] flex-col px-4">
        <section className="border-b border-[var(--rule)] py-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0 flex-1">
              <h2 className="text-[18px] font-medium">Choose a scenario</h2>
              <p className="mt-1 text-[13px] text-[var(--mute)]">
                Sample workspace for GitHub, Linear, Stripe, Slack, and telemetry. Handlers and the sandbox are real.
              </p>
              <div className="mt-4 divide-y divide-[var(--rule)] border-y border-[var(--rule)]">
                {scenarios.map((item) => {
                  const active = item.id === scenarioId;
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        setScenarioId(item.id);
                        setScript(item.script);
                        resetRunState();
                      }}
                      className={`flex min-h-11 w-full flex-col items-start gap-1 border-l-2 py-3 pl-3 text-left sm:flex-row sm:items-baseline sm:justify-between sm:gap-4 ${
                        active ? "border-[var(--ink)] text-[var(--ink)]" : "border-transparent text-[var(--mute)]"
                      }`}
                    >
                      <span className={`text-[15px] ${active ? "font-medium" : ""}`}>
                        {item.title}
                        {active ? <span className="ml-2 text-[12px] font-normal text-[var(--mute)]">Selected</span> : null}
                      </span>
                      <span className="mono text-[12px]">{item.systems.join(", ")}</span>
                    </button>
                  );
                })}
              </div>
              {scenario ? <p className="mt-4 max-w-3xl text-[14px] leading-6">{scenario.question}</p> : null}
            </div>
            <button
              onClick={() => void runBenchmark()}
              disabled={running || !scenario}
              className="min-h-11 shrink-0 bg-[var(--ink)] px-5 text-[15px] text-[var(--paper)] disabled:opacity-50"
            >
              {running ? "Running both engines" : "Run benchmark"}
            </button>
          </div>
        </section>

        <section className="border-b border-[var(--rule)] py-5">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
            <h2 className="text-[18px] font-medium">Comparison</h2>
            <p className="text-[13px] text-[var(--mute)]">
              {comparison
                ? comparison.answersMatch
                  ? "Both engines returned the same verified answer. Ground-truth checks are listed with the metrics."
                  : "Live answers can differ. Inspect both outputs and the ground-truth checks below."
                : "Run the benchmark to fill the scale."}
            </p>
          </div>

          <div className="mt-5 grid gap-6 lg:grid-cols-[1.4fr_1fr]">
            <div>
              <ScaleRow
                label="Billed tokens"
                classic={classicBilled}
                code={codeBilled}
                max={maxBilled}
                classicText={classicBilled ? classicBilled.toLocaleString() : "—"}
                codeText={codeBilled ? codeBilled.toLocaleString() : "—"}
              />
              <ScaleRow
                label="Round trips"
                classic={classicMetrics?.roundTrips ?? 0}
                code={codeMetrics?.roundTrips ?? 0}
                max={maxRounds}
                classicText={classicMetrics ? String(classicMetrics.roundTrips) : "—"}
                codeText={codeMetrics ? String(codeMetrics.roundTrips) : "—"}
              />
            </div>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 text-[13px]">
              <Metric label="Tokens saved" value={comparison ? `${comparison.tokensSavedPct}%` : "—"} />
              <Metric
                label="Latency"
                value={comparison ? formatMs(comparison.classicLatencyMs) : "—"}
                note={comparison ? `Code Mode ${formatMs(comparison.codeModeLatencyMs)}` : undefined}
              />
              <Metric
                label="Cost / 1,000 runs, no cache"
                value={comparison ? formatUsd(comparison.classicCostPerThousandUsd) : "—"}
                note={comparison ? `Code Mode ${formatUsd(comparison.codeModeCostPerThousandUsd)}` : undefined}
              />
              <Metric
                label="Cost / 1,000 runs, with cache"
                value={comparison ? formatUsd(comparison.classicCostPerThousandUsdCached) : "—"}
                note={comparison ? `Code Mode ${formatUsd(comparison.codeModeCostPerThousandUsdCached)}` : undefined}
              />
              <Metric
                label="Round trips"
                value={comparison ? `${comparison.classicRoundTrips} / ${comparison.codeModeRoundTrips}` : "—"}
              />
              <Metric
                label="Classic vs Code Mode"
                value={comparison ? (comparison.answersMatch ? "Match" : "Differ") : "—"}
              />
              <Metric
                label="Classic vs ground truth"
                value={
                  comparison && typeof comparison.classicMatchesGroundTruth === "boolean"
                    ? comparison.classicMatchesGroundTruth
                      ? "Match"
                      : "Miss"
                    : "—"
                }
              />
              <Metric
                label="Code Mode vs ground truth"
                value={
                  comparison && typeof comparison.codeModeMatchesGroundTruth === "boolean"
                    ? comparison.codeModeMatchesGroundTruth
                      ? "Match"
                      : "Miss"
                    : "—"
                }
              />
            </dl>
          </div>
          <p className="mt-4 text-[12px] text-[var(--mute)]">
            {liveEnabled && isPlausibleApiKey(apiKey)
              ? `Latency is measured from the live ${comparison?.pricingModel ?? (provider === "anthropic" ? ANTHROPIC_LIVE_MODEL : OPENAI_LIVE_MODEL)} call and the in-process tool handlers. Costs use that model's list prices, with and without prompt caching.`
              : `Latency includes modeled model round trips plus measured tool and sandbox time. Built-in Simulation Mode prices tokens with ${MODEL_PRICES[BUILTIN_PRICING_MODEL].label} list prices and does not call a live LLM.`}
          </p>
          {error ? <p className="mt-3 text-[14px] text-[var(--ink)]">{error}</p> : null}
        </section>

        <section className="grid min-w-0 border-b border-[var(--rule)] lg:grid-cols-2">
          <EnginePanel
            title="Classic MCP"
            accent="var(--classic)"
            fill={classicFill}
            tokens={classicTokens}
            metrics={classicMetrics}
            result={classicResult}
            traces={traces.filter((t) => t.engine === "classic")}
            traceRef={classicTraceRef}
            empty="Classic MCP will stream each schema load, tool call, and payload here."
          />
          <EnginePanel
            title="Code Mode"
            accent="var(--code)"
            fill={codeFill}
            tokens={codeTokens}
            metrics={codeMetrics}
            result={codeResult}
            traces={traces.filter((t) => t.engine === "codemode")}
            traceRef={codeTraceRef}
            empty="Code Mode will discover stubs, then run the sandbox script here."
            divided
          />
        </section>

        <section className="py-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="text-[18px] font-medium">Sandbox editor</h2>
              <p className="mt-1 text-[13px] text-[var(--mute)]">
                Edit the Code Mode script and run it against the same tool handlers. Benchmark runs never treat this editor text as a Live Mode override. node:vm is not a hardened public security boundary.
              </p>
            </div>
            <div className="flex gap-2">
              <button
                className="min-h-11 border border-[var(--ink)] px-4 text-[14px]"
                onClick={() => {
                  if (!scenario) return;
                  setScript(scenario.script);
                  setSandboxOut(null);
                }}
              >
                Reset script
              </button>
              <button
                className="min-h-11 bg-[var(--ink)] px-4 text-[14px] text-[var(--paper)] disabled:opacity-50"
                onClick={() => void rerunSandbox()}
                disabled={sandboxRunning}
              >
                {sandboxRunning ? "Running sandbox" : "Re-run edited script"}
              </button>
            </div>
          </div>
          <textarea
            value={script}
            onChange={(e) => setScript(e.target.value)}
            spellCheck={false}
            aria-label="Code Mode script"
            className="mono mt-4 h-[320px] w-full max-w-full resize-y border border-[var(--ink)] bg-white p-3 text-[12px] leading-5 text-[var(--ink)]"
          />
          {sandboxOut ? (
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <pre className="mono max-w-full overflow-auto border-t border-[var(--rule)] pt-3 text-[12px] text-[var(--mute)]">
                {sandboxOut.stdout.length ? sandboxOut.stdout.join("\n") : "No stdout"}
                {sandboxOut.error ? `\n${sandboxOut.error}` : ""}
                {`\nLatency ${sandboxOut.latencyMs} ms`}
              </pre>
              <pre className="mono max-w-full overflow-auto border-t border-[var(--rule)] pt-3 text-[12px]">
                {JSON.stringify(sandboxOut.result, null, 2)}
              </pre>
            </div>
          ) : null}
        </section>
      </main>

      <footer className="border-t border-[var(--ink)] px-4 py-5 text-[12px] text-[var(--mute)]">
        <div className="mx-auto max-w-[1280px]">
          Built by Nayil. Interactive architecture demo. Sample datasets, real handlers, worker sandbox with documented node:vm limits.
        </div>
      </footer>

      {inspectorOpen ? (
        <div className="fixed inset-0 z-40 bg-[var(--paper)]">
          <div className="flex h-full flex-col">
            <div className="flex items-start justify-between gap-4 border-b border-[var(--ink)] px-4 py-4">
              <div>
                <h2 className="text-[22px] font-medium">Tool schemas</h2>
                <p className="mt-1 max-w-3xl text-[13px] text-[var(--mute)]">
                  All 32 MCP schemas cost {schemaTokens.toLocaleString()} tokens.
                  {lastDiscovered.length ? ` Last discovery used ${lastDiscovered.join(", ")}.` : " Code Mode typically loads up to 12 namespace-diversified stubs."}
                </p>
              </div>
              <button className="min-h-11 border border-[var(--ink)] px-4 text-[14px]" onClick={() => setInspectorOpen(false)}>
                Close
              </button>
            </div>
            <div className="grid min-h-0 flex-1 md:grid-cols-[300px_1fr]">
              <div className="overflow-auto border-b border-[var(--rule)] md:border-r md:border-b-0">
                {tools.map((tool) => (
                  <button
                    key={tool.name}
                    onClick={() => setSelectedTool(tool.name)}
                    className={`block min-h-11 w-full border-b border-[var(--rule)] px-4 py-2 text-left ${
                      selected?.name === tool.name ? "bg-[var(--paper-2)]" : ""
                    }`}
                  >
                    <span className="mono text-[12px]">{tool.name}</span>
                    <span className="mono mt-1 block text-[11px] text-[var(--mute)]">{tool.tokens} schema tokens</span>
                  </button>
                ))}
              </div>
              <div className="overflow-auto px-4 py-4">
                {selected ? (
                  <>
                    <p className="text-[14px] leading-6">{selected.description}</p>
                    <h3 className="mt-5 text-[15px] font-medium">Full MCP JSON schema</h3>
                    <pre className="mono mt-2 overflow-auto border-t border-[var(--rule)] pt-3 text-[12px]">
                      {JSON.stringify({ name: selected.name, description: selected.description, inputSchema: selected.inputSchema }, null, 2)}
                    </pre>
                    <h3 className="mt-5 text-[15px] font-medium">Code Mode SDK stub</h3>
                    <pre className="mono mt-2 overflow-auto border-t border-[var(--rule)] pt-3 text-[12px]">{selected.stub}</pre>
                  </>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {settingsOpen ? (
        <div className="fixed inset-0 z-40 flex items-end justify-center bg-[rgba(20,24,29,0.28)] p-0 sm:items-center sm:p-4">
          <div className="w-full max-w-md border border-[var(--ink)] bg-[var(--paper)] p-5">
            <h2 className="text-[20px] font-medium">Live LLM Mode (BYOK)</h2>
            <p className="mt-2 text-[14px] leading-6 text-[var(--mute)]">
              Built-in Simulation Mode needs no key and does not call a live model. A visitor key stays in browser memory and is sent only with the current request. It is never written to disk. OpenAI uses {OPENAI_LIVE_MODEL}. Anthropic uses {ANTHROPIC_LIVE_MODEL}.
            </p>
            <label className="mt-4 block text-[13px]" htmlFor="provider">
              Provider
            </label>
            <select
              id="provider"
              value={provider}
              onChange={(e) => setProvider(e.target.value as "openai" | "anthropic")}
              className="mt-1 min-h-11 w-full border border-[var(--ink)] bg-white px-3 text-[14px]"
            >
              <option value="openai">OpenAI</option>
              <option value="anthropic">Anthropic</option>
            </select>
            <label className="mt-3 block text-[13px]" htmlFor="api-key">
              API key
            </label>
            <input
              id="api-key"
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              autoComplete="off"
              className="mt-1 min-h-11 w-full border border-[var(--ink)] bg-white px-3 text-[14px]"
              placeholder="Held in memory only"
            />
            <label className="mt-3 flex min-h-11 items-center gap-2 text-[14px]">
              <input type="checkbox" checked={liveEnabled} onChange={(e) => setLiveEnabled(e.target.checked)} />
              Use Live LLM Mode for the next run
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <button
                className="min-h-11 border border-[var(--ink)] px-4 text-[14px]"
                onClick={() => {
                  setApiKey("");
                  setLiveEnabled(false);
                }}
              >
                Clear key
              </button>
              <button className="min-h-11 bg-[var(--ink)] px-4 text-[14px] text-[var(--paper)]" onClick={() => setSettingsOpen(false)}>
                Done
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Metric({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div>
      <dt className="text-[var(--mute)]">{label}</dt>
      <dd className="mono mt-1 text-[18px] text-[var(--ink)]">{value}</dd>
      {note ? <p className="mono mt-1 text-[12px] text-[var(--mute)]">{note}</p> : null}
    </div>
  );
}

function ScaleRow({
  label,
  classic,
  code,
  max,
  classicText,
  codeText,
}: {
  label: string;
  classic: number;
  code: number;
  max: number;
  classicText: string;
  codeText: string;
}) {
  return (
    <div className="mb-4">
      <p className="text-[13px] text-[var(--mute)]">{label}</p>
      <div className="mt-2 space-y-2">
        <Bar name="Classic MCP" value={classic} max={max} text={classicText} color="var(--classic)" />
        <Bar name="Code Mode" value={code} max={max} text={codeText} color="var(--code)" />
      </div>
    </div>
  );
}

function Bar({ name, value, max, text, color }: { name: string; value: number; max: number; text: string; color: string }) {
  const width = value <= 0 ? 0 : Math.max(2, Math.round((value / max) * 100));
  return (
    <div className="grid grid-cols-[92px_1fr_72px] items-center gap-3">
      <span className="text-[12px]">{name}</span>
      <div className="h-3 bg-[var(--paper-2)]">
        <div className="h-full" style={{ width: `${width}%`, background: color }} />
      </div>
      <span className="mono text-right text-[12px]">{text}</span>
    </div>
  );
}

function EnginePanel({
  title,
  accent,
  fill,
  tokens,
  metrics,
  result,
  traces,
  traceRef,
  empty,
  divided,
}: {
  title: string;
  accent: string;
  fill: number;
  tokens: TokenBreakdown;
  metrics: EngineMetrics | null;
  result: unknown;
  traces: TraceLine[];
  traceRef: React.RefObject<HTMLDivElement | null>;
  empty: string;
  divided?: boolean;
}) {
  return (
    <article className={`min-w-0 py-5 ${divided ? "lg:border-l lg:border-[var(--rule)] lg:pl-6" : "lg:pr-6"}`}>
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-[18px] font-medium" style={{ color: accent }}>
          {title}
        </h2>
        <p className="mono text-[12px] text-[var(--mute)]">
          {metrics ? `${metrics.roundTrips} rounds, ${metrics.toolCalls} tool calls` : traces.length ? "Running" : "Idle"}
        </p>
      </div>
      <div className="mt-3">
        <div className="mb-1 flex justify-between text-[12px] text-[var(--mute)]">
          <span>Context window</span>
          <span className="mono">{fill.toFixed(1)}%</span>
        </div>
        <div className="h-2 bg-[var(--paper-2)]">
          <div className="h-full" style={{ width: `${Math.min(100, fill)}%`, background: accent }} />
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-3 text-[12px]">
        <div>
          <dt className="text-[var(--mute)]">Schemas</dt>
          <dd className="mono">{tokens.schemas.toLocaleString()}</dd>
        </div>
        <div>
          <dt className="text-[var(--mute)]">Intermediate</dt>
          <dd className="mono">{tokens.intermediate.toLocaleString()}</dd>
        </div>
        <div>
          <dt className="text-[var(--mute)]">Output</dt>
          <dd className="mono">{tokens.output.toLocaleString()}</dd>
        </div>
      </dl>
      <div ref={traceRef} className="mt-4 h-[320px] max-w-full overflow-auto border-y border-[var(--rule)]">
        {traces.length === 0 ? <p className="py-3 text-[13px] text-[var(--mute)]">{empty}</p> : null}
        {traces.map((line) => (
          <details key={line.id} className="border-b border-[var(--rule)] py-2">
            <summary className="flex min-h-11 cursor-pointer list-none items-start justify-between gap-3">
              <span className="min-w-0">
                <span className="mono block text-[12px] text-[var(--mute)]">{line.kind}</span>
                <span className="block text-[14px] leading-5">{line.title}</span>
              </span>
              {line.tokens !== undefined ? <span className="mono shrink-0 text-[12px]">{line.tokens.toLocaleString()}</span> : null}
            </summary>
            {line.detail ? (
              <div className="mt-2">
                {line.detail.endsWith("…") ? <p className="mb-1 text-[12px] text-[var(--mute)]">Payload preview</p> : null}
                <pre className="mono max-h-56 overflow-auto whitespace-pre-wrap break-words text-[12px] leading-5 text-[var(--mute)]">
                  {formatDetail(line.detail)}
                </pre>
              </div>
            ) : null}
          </details>
        ))}
      </div>
      <details className="mt-3">
        <summary className="min-h-11 cursor-pointer text-[13px]">Final output</summary>
        <pre className="mono mt-2 max-h-[220px] overflow-auto text-[11px] leading-5">
          {result ? JSON.stringify(result, null, 2) : "The final output appears after the run."}
        </pre>
      </details>
    </article>
  );
}
