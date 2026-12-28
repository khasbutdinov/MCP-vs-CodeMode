#!/usr/bin/env node
/**
 * Capture real BYOK live runs into results.json.
 *
 * This script never invents metrics. It requires a running demo server and a
 * visitor-style API key in the environment:
 *
 *   OPENAI_API_KEY=... npm run capture-results
 *   ANTHROPIC_API_KEY=... LLM_PROVIDER=anthropic npm run capture-results
 *
 * Optional:
 *   BASE_URL=http://localhost:3000
 *   CAPTURE_RUNS=8
 *   CAPTURE_SCENARIO=q4-churn-refund-audit
 *
 * results.json is rewritten after every completed run so earlier captures
 * survive a later failure. Engine-specific errors are kept when a run fails.
 */

import { writeFileSync } from "node:fs";

const BASE_URL = process.env.BASE_URL ?? "http://localhost:3000";
const RUNS = Math.max(5, Math.min(10, Number(process.env.CAPTURE_RUNS ?? 8) || 8));
const provider = (process.env.LLM_PROVIDER ?? (process.env.ANTHROPIC_API_KEY && !process.env.OPENAI_API_KEY ? "anthropic" : "openai")).toLowerCase();
const apiKey = provider === "anthropic" ? process.env.ANTHROPIC_API_KEY : process.env.OPENAI_API_KEY;
const onlyScenario = process.env.CAPTURE_SCENARIO;
const RESULTS_PATH = "results.json";
const resultsFile = new URL("../results.json", import.meta.url);
const RESULTS_NOTE =
  "Real BYOK live runs captured by scripts/capture-live-results.mjs. Built-in simulation results are not stored here.";

if (!apiKey) {
  console.error("Set OPENAI_API_KEY or ANTHROPIC_API_KEY before capturing live results.");
  process.exit(1);
}

async function loadScenarios() {
  const res = await fetch(`${BASE_URL}/api/scenarios`);
  if (!res.ok) {
    throw new Error(`Could not load scenarios from ${BASE_URL}. Start the app with npm run dev or npm start.`);
  }
  const json = await res.json();
  const scenarios = Array.isArray(json.scenarios) ? json.scenarios : [];
  if (onlyScenario) return scenarios.filter((scenario) => scenario.id === onlyScenario);
  return scenarios;
}

function formatEngineError(event) {
  const engine = typeof event.engine === "string" && event.engine ? event.engine : "unknown";
  const message = typeof event.error === "string" && event.error ? event.error : "Engine failed.";
  return `${engine}: ${message}`;
}

function boolField(value) {
  return typeof value === "boolean" ? value : undefined;
}

function summarizeRuns(runs) {
  const scored = runs.filter(
    (run) => typeof run.classicMatchesGroundTruth === "boolean" && typeof run.codeModeMatchesGroundTruth === "boolean",
  );
  const answersMatchCount = runs.filter((run) => run.answersMatch === true).length;
  const classicMatchesGroundTruthCount = scored.filter((run) => run.classicMatchesGroundTruth).length;
  const codeModeMatchesGroundTruthCount = scored.filter((run) => run.codeModeMatchesGroundTruth).length;
  const scoredCount = scored.length;
  return {
    runCount: runs.length,
    answersMatchCount,
    scoredGroundTruthCount: scoredCount,
    classicMatchesGroundTruthCount,
    codeModeMatchesGroundTruthCount,
    classicGroundTruthAccuracy: scoredCount === 0 ? null : Math.round((classicMatchesGroundTruthCount / scoredCount) * 1000) / 10,
    codeModeGroundTruthAccuracy: scoredCount === 0 ? null : Math.round((codeModeMatchesGroundTruthCount / scoredCount) * 1000) / 10,
  };
}

function writeResults(runs) {
  const payload = {
    generatedAt: new Date().toISOString(),
    note: RESULTS_NOTE,
    provider,
    summary: summarizeRuns(runs),
    runs,
  };
  writeFileSync(resultsFile, `${JSON.stringify(payload, null, 2)}\n`);
}

async function runOnce(scenarioId) {
  const res = await fetch(`${BASE_URL}/api/benchmark`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-llm-provider": provider,
      "x-llm-key": apiKey,
    },
    body: JSON.stringify({ scenarioId }),
  });
  if (!res.ok || !res.body) {
    const text = await res.text();
    throw new Error(text || `Benchmark failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let complete = null;
  let runError = null;
  const engineErrors = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() ?? "";
    for (const chunk of chunks) {
      const line = chunk.split("\n").find((entry) => entry.startsWith("data: "));
      if (!line) continue;
      const event = JSON.parse(line.slice(6));
      if (event.type === "run_complete") complete = event;
      if (event.type === "engine_error") engineErrors.push(formatEngineError(event));
      if (event.type === "run_error") runError = event.error;
    }
  }
  if (!complete) {
    if (engineErrors.length > 0) throw new Error(engineErrors.join("; "));
    throw new Error(runError || "Live run finished without run_complete.");
  }
  return complete;
}

const scenarios = await loadScenarios();
if (scenarios.length === 0) {
  console.error("No scenarios available to capture.");
  process.exit(1);
}

const runs = [];
for (let i = 0; i < RUNS; i++) {
  const scenario = scenarios[i % scenarios.length];
  process.stderr.write(`Capture ${i + 1}/${RUNS}: ${scenario.id}\n`);
  try {
    const complete = await runOnce(scenario.id);
    const classicMatchesGroundTruth = boolField(complete.comparison?.classicMatchesGroundTruth);
    const codeModeMatchesGroundTruth = boolField(complete.comparison?.codeModeMatchesGroundTruth);
    runs.push({
      capturedAt: new Date().toISOString(),
      provider,
      scenarioId: scenario.id,
      comparison: complete.comparison,
      classic: complete.classic,
      codeMode: complete.codeMode,
      answersMatch: complete.comparison?.answersMatch ?? false,
      ...(classicMatchesGroundTruth === undefined ? {} : { classicMatchesGroundTruth }),
      ...(codeModeMatchesGroundTruth === undefined ? {} : { codeModeMatchesGroundTruth }),
    });
    writeResults(runs);
    process.stderr.write(`Wrote ${runs.length} live run(s) to ${RESULTS_PATH}\n`);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (runs.length > 0) {
      console.error(`Capture stopped after ${runs.length} completed run(s). ${RESULTS_PATH} still holds those results.`);
    }
    console.error(message);
    process.exit(1);
  }
}

console.log(`Wrote ${runs.length} live runs to ${RESULTS_PATH}`);
