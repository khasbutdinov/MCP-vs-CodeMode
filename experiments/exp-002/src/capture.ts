import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { limits, maxRunUsd, model, price } from "./contract";
import { openAI } from "./live";
import { liveReport } from "./live-report";
import { startNetwork } from "./network";
import { checkSchedule, paired, report, schedule, uniqueTime, type Phase } from "./report";
import { runPair, type Measurement, type Pair } from "./run";

const json = (data: unknown) => `${JSON.stringify(data, null, 2)}\n`;
const root = "captures/";
export function profile(phase: Phase, args: string[] = []) {
  const turns = args.filter((arg) => arg.startsWith("--turns"));
  if (phase === "medium") {
    if (turns.length) throw Error("The medium pilot fixes the limit at 40 model calls");
    return { dir: "captures/medium", budget: { ...limits, turns: 40 } };
  }
  if (!turns.length) return { dir: root + phase, budget: limits };
  if (phase !== "hard" || turns.length !== 1 || turns[0] !== "--turns=40")
    throw Error("Only the hard pilot supports --turns=40");
  return { dir: "captures/hard-40", budget: { ...limits, turns: 40 } };
}
function read(phase: Phase, { dir, budget } = profile(phase)) {
  const log = JSON.parse(readFileSync(`${dir}/pairs.json`, "utf8"));
  if (
    log.phase !== phase ||
    log.model !== model ||
    log.provider !== "openai" ||
    log.limits.turns !== budget.turns
  )
    throw Error("Wrong capture provenance");
  return log.pairs as Pair[];
}
export function phaseOf(value: string): Phase {
  if (value !== "pilot" && value !== "main" && value !== "hard" && value !== "medium")
    throw Error("Specify pilot, medium, hard or main");
  return value;
}
export function summarize(phase: Phase, args: string[] = []) {
  const settings = profile(phase, args);
  const dir = `${settings.dir}/`;
  const attempts: Measurement[] = readFileSync(`${dir}attempts.jsonl`, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const pairs = existsSync(`${dir}pairs.json`) ? read(phase, settings) : [];
  const pending = attempts.slice(pairs.length * 2);
  writeFileSync(`${dir}report.html`, liveReport(phase, pairs, settings.budget.turns));
  return {
    phase,
    ...report(pairs, phase),
    attempts: attempts.length,
    unfinished: pending.map((row) => ({ error: row.error, match: row.match, modelCalls: row.modelCalls })),
    exportBlocked: phase !== "main" || pending.length > 0 || pairs.length !== schedule(phase).length,
  };
}
export function exportMain() {
  if (summarize("main").exportBlocked) throw Error("Incomplete capture. Inspect the attempt log.");
  const data = paired("main", read("main"));
  writeFileSync("results.json", json(data), { flag: "wx" });
  console.log("Exported", data.runs.length, "main pairs to experiments/exp-002/results.json");
}

export function authorize(phase: Phase, args: string[], readKey: () => string | undefined) {
  const cap = Number(args.find((k) => k.startsWith("--budget-usd="))?.split("=")[1]);
  if (!args.includes("--confirm-paid") || !Number.isFinite(cap) || cap <= 0)
    throw Error(
      "Paid capture disabled. A positive --budget-usd, --confirm-paid and OPENAI_API_KEY are required.",
    );
  if (cap < maxRunUsd * 2) throw Error("Budget too small to start one full pair");
  if (phase === "medium" && cap > 2) throw Error("The approved medium batch cap is USD 2");
  if (phase === "main") checkSchedule(read("pilot"), "pilot");
  if (existsSync(profile(phase, args).dir))
    throw Error("A capture already exists. Review it before starting another batch.");
  const key = readKey()?.trim();
  if (!key) throw Error("Missing OPENAI_API_KEY");
  return { cap, key };
}

// Read just one setting, only after the paid-capture gates. Never source shell code.
function captureKey() {
  const file = ".env.local";
  if (existsSync(file)) {
    if (!lstatSync(file).isFile()) throw Error("Expected a regular .env.local file");
    try {
      const key = parseEnv(readFileSync(file, "utf8")).OPENAI_API_KEY?.trim();
      if (key) return key;
    } catch {
      throw Error("Unable to read the local API key setting");
    }
  }
  return process.env.OPENAI_API_KEY;
}

export async function capture(phase: Phase, args: string[]) {
  const { cap, key } = authorize(phase, args, captureKey);
  const provider = openAI(key);
  const slots = schedule(phase);
  const { dir: folder, budget } = profile(phase, args);
  const dir = `${folder}/`;
  const pairs: Pair[] = [];
  let last = 0,
    cost = 0;
  const net = await startNetwork();
  try {
    mkdirSync(root, { recursive: true });
    mkdirSync(dir);
    const meta = { provider: "openai", model, phase, cap, limits: budget, slots, discovery: net.discovery };
    writeFileSync(`${dir}plan.json`, json(meta));
    for (const { scenarioId, order } of slots) {
      if (cost + 2 * maxRunUsd > cap + 1e-9)
        throw Error("Insufficient budget for another complete pair. Stopping.");
      last = uniqueTime(last);
      const capturedAt = new Date(last).toISOString();
      // Persist each finished arm before the next can start. Never retry an unknown bill.
      const pair = await runPair(
        net,
        provider,
        scenarioId,
        order,
        capturedAt,
        (method, row) => {
          const line = `${JSON.stringify({ scenarioId, order, capturedAt, method, ...row })}\n`;
          appendFileSync(`${dir}attempts.jsonl`, line);
          const { billedInputTokens: input, billedOutputTokens: output } = row;
          const unknown = input === null || output === null;
          if (unknown || row.error) appendFileSync(`${dir}incidents.jsonl`, line);
          if (unknown || row.error === "model_mismatch") {
            throw Error(
              "Capture stopped. Inspect incidents.jsonl and reconcile with provider records before export.",
            );
          }
          cost += price(input, output);
          if (cost > cap || input > budget.input || output > budget.output)
            throw Error("Token or cost overrun. Stopping.");
        },
        budget,
      );
      pairs.push(pair);
      writeFileSync(`${dir}pairs.json`, json({ ...meta, pairs }));
      writeFileSync(`${dir}report.json`, json(report(pairs)));
      console.log(
        phase,
        pairs.length,
        "/",
        slots.length,
        scenarioId,
        "uncached estimate USD",
        cost.toFixed(6),
      );
    }
    checkSchedule(pairs, phase);
  } finally {
    await net.close();
  }
}
