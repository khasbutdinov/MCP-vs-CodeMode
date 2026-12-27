import { methods, model, SCENARIOS } from "./contract";
import { report, type Phase } from "./report";
import type { Measurement, Pair } from "./run";
import { HARD } from "./hard";

const name = { directMcp: "A · Direct MCP", a2aMcp: "B · A2A + MCP" };
const safe = (s: unknown) =>
  String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const number = (n: number | null) =>
  n === null ? "—" : n.toLocaleString("en-US", { maximumFractionDigits: 2 });

function summary(group: ReturnType<typeof report>["scenarios"][number] | ReturnType<typeof report>) {
  const { both, onlyA, onlyB, neither } = group.outcome;
  return `<p>Both correct <b>${both}</b> · A only <b>${onlyA}</b> · B only <b>${onlyB}</b> · Neither <b>${neither}</b></p>
    <div class="scroll"><table><thead><tr><th>Method</th><th>Matches</th><th>Median ms</th><th>Faster</th><th>Input</th><th>Output</th><th>Median tokens</th><th>Tokens / match</th><th>Model</th><th>MCP</th><th>A2A</th><th>Errors</th></tr></thead>
    <tbody>${methods
      .map((method) => {
        const s = group[method];
        return `<tr><th>${name[method]}</th><td>${s.matches}/${s.attempts}</td>${[s.medianMs, s.faster, s.billedInputTokens, s.billedOutputTokens, s.medianTokens, s.tokensPerMatch, s.modelCalls, s.mcpCalls, s.a2aCalls, s.errors].map((n) => `<td>${number(n)}</td>`).join("")}</tr>`;
      })
      .join("")}</tbody></table></div>`;
}

function trace(row: Measurement, scale: number) {
  const check = (result: boolean | null, label: string) =>
    result === null ? "" : ` · ${label} ${result ? "✓" : "×"}`;
  return `<p>${row.match ? "Match" : "Miss"} · ${number(row.latencyMs)} ms${check(row.rankOrder, "Top 10 order")}${check(row.slackEvidence, "Slack evidence")} ${safe(row.error ?? "")}</p>
    ${row.mismatchedFields?.length ? `<p>Fields that differed · ${safe(row.mismatchedFields.join(", "))}</p>` : ""}
    ${row.trace
      .map((s) => {
        const detail = s.usage ? `${s.usage.input} in · ${s.usage.output} out` : s.wire?.method;
        return `<div class="event"><code>${safe(s.actor)} · ${safe(s.name)} <small>${safe(detail ?? "")} ${safe(s.error ?? "")}</small></code>
        <aside><i style="left:${(100 * s.startMs) / scale}%;width:${(100 * s.durationMs) / scale}%"></i></aside><span>${number(s.durationMs)} ms</span></div>`;
      })
      .join("")}`;
}

// A local review artifact. The public paired-v1 file never includes these traces.
export function liveReport(phase: Phase, pairs: Pair[], turns?: number) {
  if (pairs.some((p) => methods.some((m) => p.measurements[m].mode !== "live")))
    throw Error("Expected live rows");
  const tasks = phase === "hard" ? HARD : SCENARIOS;
  const stats = report(pairs, phase === "hard");
  const sections = stats.scenarios.map((group, i) => {
    const sample = pairs.filter((pair) => pair.scenarioId === group.scenarioId);
    if (!sample.length) return "";
    return `<section><h2>${safe(tasks[i].title)}</h2>${summary(group)}${sample
      .map((pair) => {
        const scale = Math.max(
          1,
          ...methods.flatMap((m) => pair.measurements[m].trace.map((s) => s.startMs + s.durationMs)),
        );
        return `<details><summary>${safe(pair.capturedAt)} · ${safe(pair.order)} · ${methods.map((m) => (pair.measurements[m].match ? "✓" : "×")).join(" / ")}</summary>
      <div class="pair">${methods.map((m) => `<article><strong>${name[m]}</strong>${trace(pair.measurements[m], scale)}</article>`).join("")}</div></details>`;
      })
      .join("")}</section>`;
  });
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>EXP-002 · ${phase}</title><style>
    body{font:14px/1.5 system-ui;background:#f7f8fa;color:#202533;margin:32px auto;padding:0 3%;max-width:1250px;font-variant-numeric:tabular-nums}
    section{background:white;margin:18px 0;border:1px solid #e5e7ed;padding:16px 22px;border-radius:14px}h2{margin:0;font-size:19px}p{color:#616977}
    .scroll{overflow:auto}table{width:100%;white-space:nowrap;border-spacing:0}td,th{padding:8px;text-align:right;border-top:1px solid #e5e7ed}th:first-child{text-align:left}
    summary{cursor:pointer;padding:12px 0}details{border-top:1px solid #e5e7ed}
    .pair{display:grid;gap:25px;grid-template-columns:repeat(auto-fit,minmax(min(420px,100%),1fr));margin:12px auto}
    .event{display:grid;grid-template-columns:minmax(0,1.5fr) 1fr 72px;gap:6px;align-items:center;font-size:12px;padding:6px 0}
    code{overflow-wrap:anywhere}small{display:block;color:#667}span{text-align:right}aside,i{height:8px;border-radius:5px}aside{background:#eff1f6;position:relative}i{position:absolute;background:#6750dd;min-width:2px}article+article i{background:#008c82}
    </style><h1>EXP-002 · ${phase} · ${model}</h1>
    ${turns ? `<p>Each method can make up to ${turns} model calls per question. The coordinator and all specialists share this limit.</p>` : ""}
    <p>${stats.attempts} attempts in ${pairs.length} complete pairs · 0 excluded from these pairs. See attempts.jsonl for interrupted pairs.</p>
    <section><h2>All questions</h2>${summary(stats)}</section>
    <p>Expand a pair to inspect both timelines. Times are relative to the start of each method. Tokens per match include failed runs. A dash means undefined.</p>
    ${sections.join("")}</html>`.replace(/[ \t]+$/gm, "");
}
