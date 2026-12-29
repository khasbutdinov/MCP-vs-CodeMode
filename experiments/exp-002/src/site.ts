import { readFileSync } from "node:fs";
import { build } from "esbuild";
import express from "express";
import { isScenarioId } from "../../exp-001/src/lib/scenarios/catalog";
import { type limits, methods, model, SCENARIOS } from "./contract";
import { HARD, isHard } from "./hard";
import { MEDIUM, isMedium } from "./medium";
import { mediumSummary } from "./medium-summary";
import { demo } from "./demo";
import type { Network } from "./network";
import { runPair, type Pair } from "./run";
import { checkSchedule, report } from "./report";

export type Pilot = "pilot" | "medium" | "hard";
function questions(phase: Pilot) {
  return phase !== "pilot"
    ? (phase === "medium" ? MEDIUM : HARD).map(({ id, title, question, label, rules, format }) => ({
        id,
        title,
        question,
        label,
        rules,
        format,
      }))
    : SCENARIOS.map(({ id, title, question }) => ({ id, title, question }));
}

export async function sample(net: Network, phase: Pilot = "pilot") {
  const pairs: Pair[] = [];
  const scenarios = questions(phase);
  for (const [i, { id }] of scenarios.entries()) {
    const pair = await runPair(net, demo, id, i % 2 ? "BA" : "AB");
    for (const key of methods) {
      const m = pair.measurements[key];
      if (!m.match || m.missingSystems.length || m.slackEvidence === false || m.rankOrder === false)
        throw Error(`Demo failed in ${id} ${key} ${m.error}`);
    }
    pairs.push(pair);
  }
  return {
    mode: "demo",
    seed: 20261225,
    discovery: net.discovery,
    scenarios,
    pairs,
    report: report(pairs),
  };
}
export type Snapshot = Awaited<ReturnType<typeof sample>> & {
  model?: string;
  limits?: typeof limits;
  baseline20?: ReturnType<typeof report>;
  comparison?: ReturnType<typeof mediumSummary>;
};

export async function pilotPage(path: string, phase: Pilot = "pilot") {
  const capture = JSON.parse(readFileSync(path, "utf8"));
  if (capture.phase !== phase || capture.provider !== "openai" || capture.model !== model)
    throw Error("Expected a pilot capture from the configured model");
  const pairs: Pair[] = capture.pairs;
  checkSchedule(pairs, phase);
  const scenarios = questions(phase);
  return page({
    mode: "live",
    model,
    limits: capture.limits,
    comparison: phase === "medium" ? mediumSummary(pairs) : undefined,
    baseline20:
      phase === "hard" && capture.limits.turns === 40
        ? JSON.parse(readFileSync("hard/rerun/report.json", "utf8"))
        : undefined,
    seed: 20261225,
    discovery: capture.discovery,
    scenarios,
    pairs:
      phase === "medium" ? pairs : scenarios.flatMap((s) => pairs.filter((pair) => pair.scenarioId === s.id)),
    report: report(pairs),
  });
}

export async function page(snapshot: Snapshot) {
  const text = (file: string) => readFileSync(file, "utf8");
  const font = (file: string) => readFileSync(`node_modules/${file}.woff2`).toString("base64");
  const manrope = "@fontsource-variable/manrope/";
  const plex = "@fontsource/ibm-plex-mono/";
  const bundle = await build({
    entryPoints: ["web/app.ts"],
    bundle: true,
    minify: true,
    write: false,
    target: "es2022",
  });
  const css = text("web/style.css")
    .replace("LATIN_BASE64", font(`${manrope}files/manrope-latin-wght-normal`))
    .replace("MONO_BASE64", font(`${plex}files/ibm-plex-mono-latin-500-normal`));
  return text("web/index.html")
    .replace(
      "/* FONTS */",
      () => `${text(`node_modules/${manrope}LICENSE`)}\n${text(`node_modules/${plex}LICENSE`)}`,
    )
    .replace("/* CSS */", () => css)
    .replace('"DATA_JSON"', () => JSON.stringify(snapshot).replaceAll("<", "\\u003c"))
    .replace("/* APP */", () => bundle.outputFiles[0].text)
    .replace(/[ \t]+$/gm, "");
}

export async function serve(net: Network) {
  const app = express();
  const recorded = await pilotPage("pilot/pairs.json");
  const html = await page(await sample(net));
  const hardDemo = await page(await sample(net, "hard"));
  const firstHard = await pilotPage("hard/pilot/pairs.json", "hard");
  const hard20 = await pilotPage("hard/rerun/pairs.json", "hard");
  const hard40 = await pilotPage("hard/turns-40/pairs.json", "hard");
  const medium = await pilotPage("medium/pairs.json", "medium");
  const mediumDemo = await page(await sample(net, "medium"));
  const port = Number(process.env.PORT || 3202);
  app.use((req, res, next) => {
    if (
      ![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host ?? "") ||
      (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`)
    )
      return void res.sendStatus(403);
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.get("/", (_req, res) => {
    res.type("html").send(recorded);
  });
  app.get("/demo", (_req, res) => {
    res.type("html").send(html);
  });
  app.get(["/hard", "/hard/40"], (_req, res) => {
    res.type("html").send(hard40);
  });
  app.get("/hard/20", (_req, res) => {
    res.type("html").send(hard20);
  });
  app.get("/hard/first", (_req, res) => {
    res.type("html").send(firstHard);
  });
  app.get("/hard/demo", (_req, res) => {
    res.type("html").send(hardDemo);
  });
  app.get("/medium", (_req, res) => {
    res.type("html").send(medium);
  });
  app.get("/medium/demo", (_req, res) => {
    res.type("html").send(mediumDemo);
  });
  app.post("/api/run/:id", async (req, res) => {
    const id = req.params.id;
    if (!isScenarioId(id) && !isHard(id) && !isMedium(id)) return void res.sendStatus(404);
    res.json(await runPair(net, demo, id, "AB"));
  });
  const server = app.listen(port, "127.0.0.1", () =>
    console.log(`EXP-002 · http://127.0.0.1:${port} · recorded pilot · /demo for scripted runs`),
  );
  const stop = () => {
    server.close();
    void net.close();
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}
