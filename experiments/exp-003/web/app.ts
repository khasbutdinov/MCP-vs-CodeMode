import type { Run } from "../src/run";
import type { Study, summarize } from "../src/study";

const el = (id: string) => document.getElementById(id) as HTMLElement;
const { study, summary }: { study: Study; summary: ReturnType<typeof summarize> } = JSON.parse(
  el("data").textContent || "{}",
);
const { grid, thresholds } = summary;
const { plan, runs } = study;
const { topics } = plan;
const live = study.kind === "live";
const v2 = plan.version === "v2";
const scores = [
  ["toolSelection", "Tool selection", "Required capabilities vs. unrelated tools"],
  ["dataCompleteness", "Data completeness", "Target records retrieved per source"],
  ["calculation", "Calculation", "Correct values, joins and deductions"],
  ["finalAnswer", "Final answer", "Full match including order and citations"],
] as const;
const percentage = (n: number) => `${(100 * n).toFixed(1)}%`;
const number = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const time = (ms: number) => (ms >= 1000 ? `${number(ms / 1000)} s` : `${number(ms)} ms`);
const stamp = (n: number | null) => (n === null ? "not observed" : `${n} tools`);
const safe = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const label = (name: string) => (name === "static" ? "Static" : "Dynamic");
const mode = (name: string) => `<span class="mark ${name}">${label(name)}</span>`;
const sizeDescription = (n: number) =>
  n === 32
    ? "All 32 original tools"
    : n < 32
      ? `${n} of the original 32 tools`
      : `32 original + ${n - 32} additional tools`;
let size = 32;
let topic = topics[v2 ? 0 : 3];
let metric: "tokens" | "ms" | "matches" = "tokens";
let step = Infinity;
let timer: number | undefined;
const selected = () => grid.find((g) => g.size === size) ?? grid[0];
const pair = () => runs.filter((r) => r.size === size && r.id === topic.id);
const steps = () => Math.max(1, ...pair().map((r) => r.trace.length));

el("kind").textContent = (live ? "OpenAI pilot" : "Scripted control") + (v2 ? " · V2" : "");
el("notice").innerHTML = thresholds
  ? `<b>First qualifying catalog</b> &nbsp; Tokens · ${stamp(thresholds.tokens)} &nbsp; / &nbsp; Time · ${stamp(thresholds.time)} &nbsp; / &nbsp; Both · ${stamp(thresholds.both)}. <a href="#method">Decision rule</a>`
  : "<b>Offline check</b> One script follows known routes. Tokens are local estimates and time excludes model inference. The live crossover is still unknown.";
el("credit").textContent = live ? plan.model : "Offline replay · No API calls";
el("method-text").innerHTML =
  `<p>Each pair uses one question, one seeded data set and one MCP catalog. The two arms run separately, with alternating starting order across the study. Static sends all tool definitions on every tool-enabled turn. Dynamic starts with discover_tools, which ranks names and descriptions by keyword overlap. Up to six hits per search stay available for the rest of the run.</p>
<p>Catalogs are nested. Sizes 12–32 draw from EXP-001. Sizes 64 and 96 add read-only fixture APIs in other domains. Both arms use a warm in-memory MCP connection. The clock includes searches, model turns and tool calls. Setup, scoring and offline token counting are excluded.</p>
<p>${v2 ? "V2 checks all refunded customers, their Slack citations and the exact health ranking. It also retains the earlier score for each new answer. The rerun corrects the Slack dates and separates the billing and usage signals." : "Matches use the original EXP-001 structured checker."} Each point combines four questions. Tokens sum inputs and outputs across all turns and questions. Time is the median wall time per question. The first qualifying size must tie or beat Static on matches and lower the chosen metric at that size and every larger tested size. The joint rule requires both time and token savings. One run per arm and question gives a pilot estimate only.</p>
${v2 ? "<p>Tool selection is F1 across required capabilities. Equivalent endpoints count once and irrelevant tools reduce precision. Coverage averages the retrieved fraction of target records across required sources. Calculation awards each correct derived field or score separately. The final measure is the fraction of exact structured passes. Each attempt has equal weight.</p>" : ""}
<p>${live ? `OpenAI · ${safe(plan.model)}. Counts come from provider usage, including cached input. The uncached price estimate is $${summary.uncachedUsd?.toFixed(4)}.` : "The scripted controller builds searches from known data actions. It checks MCP calls and scoring. Estimates count serialized request and reply objects using gpt-tokenizer. These are engineering checks only. Accuracy, latency and the decision rule require live model calls."}</p>`;
el("matrix").innerHTML =
  `<div class="scroll"><table><thead><tr><th>Tools</th><th>Arm</th><th>Matches</th><th>Input</th><th>Output</th><th>Total</th><th>Median time</th><th>Searches</th></tr></thead><tbody>${grid
    .map((g) =>
      (["static", "dynamic"] as const)
        .map((key) => {
          const r = g[key];
          return `<tr><td>${g.size}</td><td>${mode(key)}</td><td>${r.matches} / ${r.n}</td><td>${number(r.input)}</td><td>${number(r.output)}</td><td>${number(r.tokens)}</td><td>${time(r.ms)}</td><td>${r.searches}</td></tr>`;
        })
        .join(""),
    )
    .join("")}</tbody></table></div>`;
const select = el("topic") as HTMLSelectElement;
topics.forEach((q, i) => {
  select.add(new Option(`0${i + 1}  /  ${q.title}`, q.id, false, topic.id === q.id));
});
select.onchange = () => {
  topic = topics[select.selectedIndex];
  showAll();
};
const series = ["static", "dynamic"] as const;

function plot() {
  const chart = el("chart");
  const width = Math.max(216, chart.clientWidth);
  const height = 221;
  const left = 44;
  const gap = (width - left - 24) / (grid.length - 1);
  const x = (i: number) => left + i * gap;
  const values = grid.flatMap((g) => [g.static[metric], g.dynamic[metric]]);
  const largest = Math.max(...values, 0.01);
  const scale = 10 ** Math.floor(Math.log10(largest / 4));
  const maximum = metric === "matches" ? topics.length : Math.ceil(largest / (scale * 4)) * scale * 4;
  const y = (n: number) => height - 12 - ((height - 32) * n) / maximum;
  const unit = (v: number) =>
    metric === "ms"
      ? maximum >= 1000
        ? number(v / 1000)
        : number(v)
      : v >= 1000
        ? `${number(v / 1000)}k`
        : number(v);
  const point = grid.findIndex((r) => r.size === size);
  el("chart-title").textContent =
    metric === "tokens"
      ? live
        ? "Total tokens"
        : "Estimated tokens"
      : metric === "ms"
        ? "Median time"
        : live
          ? "Correct answers"
          : "Script matches";
  el("unit").textContent =
    metric === "tokens"
      ? live
        ? "Input + output"
        : "Estimated · in + out"
      : metric === "ms"
        ? `${live ? "Elapsed" : "Local only"} · ${maximum >= 1000 ? "s" : "ms"}`
        : "Out of 4";
  const lines = Array.from({ length: 5 }, (_, i) => {
    const v = (maximum * i) / 4;
    return `<path d="M${left - 6} ${y(v)}H${width - 9}" stroke="#e3e8e9" /><text x="${left - 12}" y="${y(v) + 4}" text-anchor="end">${unit(v)}</text>`;
  }).join("");
  const band = `<rect x="${x(point) - 19}" width="38" y="4" height="${height - 5}" rx="8" fill="#eff2f6"/><path d="M${x(point)} 7V${height - 9}" stroke="#a2aeba" stroke-dasharray="3 4"/>`;
  const paths = series
    .map((key) => {
      const color = `var(--${key})`;
      const pos = grid.map((g, i) => `${x(i)},${y(g[key][metric])}`);
      return `<polyline points="${pos.join(" ")}" stroke="${color}" stroke-width="${key === "static" ? 3.5 : 2.8}" stroke-linejoin="round" stroke-linecap="round" fill="none" ${key === "dynamic" ? 'stroke-dasharray="7 5"' : ""}/>${grid.map((g, i) => `<circle cx="${x(i)}" cy="${y(g[key][metric])}" r="${(i === point ? 7 : 5) - (key === "dynamic" ? 1.5 : 0)}" stroke="${color}" stroke-width="2.5" fill="${i === point || key === "dynamic" ? color : "white"}"/>`).join("")}`;
    })
    .join("");
  const hits = grid
    .map(
      (g, i) =>
        `<rect class="target" data-size="${g.size}" x="${x(i) - gap / 2}" y="0" width="${gap}" height="${height}" fill="transparent"><title>${g.size} tools · Static ${number(g.static[metric])} · Dynamic ${number(g.dynamic[metric])}${metric === "ms" ? " ms" : ""}</title></rect>`,
    )
    .join("");
  chart.innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${el("chart-title").textContent} by catalog size. See All catalog sizes for values.">${band}${lines}${paths}${hits}</svg>`;
  el("sizes").style.paddingInline = `${left - 18}px 6px`;
}
let overall = v2 && live;
function quality() {
  if (!v2) return;
  el("quality").hidden = false;
  el("selected-score").textContent = `${size} tools`;
  el("selected-score").setAttribute("aria-pressed", String(!overall));
  el("all-score").setAttribute("aria-pressed", String(overall));
  const rows = runs.filter((r) => overall || r.size === size);
  el("score-grid").innerHTML = scores
    .map(
      ([key, name, help]) =>
        `<div class="measure"><b>${name}</b>${series
          .map((arm) => {
            const subset = rows.filter((r) => r.mode === arm);
            const n = subset.reduce((v, r) => v + (r.evaluation?.metrics[key] ?? 0), 0) / subset.length;
            return `<div class="track ${arm}"><span>${label(arm)}</span><div><i style="width:${n * 100}%"></i></div><strong>${percentage(n)}</strong></div>`;
          })
          .join("")}<small>${help}</small></div>`,
    )
    .join("");
  el("score-note").textContent =
    `${rows.length / 2} paired questions · Original scoring rule on these same answers · ${series.map((m) => `${label(m)} ${rows.filter((r) => r.mode === m && r.evaluation?.legacy).length}/${rows.filter((r) => r.mode === m).length}`).join(" · ")}`;
}
el("all-score").onclick = () => {
  overall = true;
  quality();
};
el("selected-score").onclick = () => {
  overall = false;
  quality();
};
function overview() {
  quality();
  const a = selected().static;
  const b = selected().dynamic;
  const pct = (100 * (b[metric] - a[metric])) / (a[metric] || 1);
  const diff = b.matches - a.matches;
  const verdict =
    metric === "matches"
      ? diff === 0
        ? "Equal match count"
        : `${Math.abs(diff)} ${diff < 0 ? "fewer" : "more"} matches`
      : pct === 0
        ? "Equal totals"
        : `${Math.abs(pct).toFixed(1)}% ${metric === "tokens" ? (pct < 0 ? "fewer tokens" : "more tokens") : pct < 0 ? "faster" : "slower"}`;
  const row = (desc: string, s: string, d: string, focus: boolean) =>
    `<tr class="${focus ? "focus" : ""}"><td>${desc}</td><td>${s}</td><td>${d}</td></tr>`;
  el("overview").innerHTML =
    `<div class="caption">Dynamic at ${size} tools</div><h2>${verdict}</h2><p>${sizeDescription(size)} · 4 questions</p>
 <table><thead><tr><th>Metric</th><th>${mode("static")}</th><th>${mode("dynamic")}</th></tr></thead><tbody>
 ${row(live ? "Correct" : "Checks", `${a.matches} / 4`, `${b.matches} / 4`, metric === "matches")}
 ${row(live ? "Total tokens" : "Est. tokens", number(a.tokens), number(b.tokens), metric === "tokens")}
 ${row(live ? "Median time" : "Local median", time(a.ms), time(b.ms), metric === "ms")}
 ${row("Turns", number(a.rounds), number(b.rounds), false)}
 ${row("Searches", number(a.searches), number(b.searches), false)}
 </tbody></table>`;
}
function inspected(r: Run) {
  const e = r.evaluation;
  if (!e) return "";
  const block = (title: string, value: unknown) =>
    `<details class="inspect"><summary>${title}</summary><pre>${safe(JSON.stringify(value, null, 2))}</pre></details>`;
  const arr = e.diagnostics.arr as
    | { reported: unknown; expected: number; sumOfReportedRows: unknown }
    | undefined;
  const diagnostic = arr
    ? `<p class="breakdown">ARR reported · ${safe(String(arr.reported))}<br>Sum of rows · ${safe(String(arr.sumOfReportedRows))}<br>Reference · ${number(arr.expected)}</p>`
    : "";
  return `<div class="row-scores">${scores.map(([k, title]) => `<div><span>${title}</span><b>${percentage(e.metrics[k])}</b></div>`).join("")}</div>
 ${r.differences?.length ? `<p class="diff">Differences · ${r.differences.map(safe).join(", ")}</p>` : ""}
 ${diagnostic}
 ${block(live ? (r.answer ? "Model answer" : "Last response · no final answer") : "Scripted answer", r.answer ?? r.trace.at(-1)?.assistant ?? null)}
 ${block("Scoring details", { legacyMatch: e.legacy, checks: e.checks, ...e.diagnostics })}
 ${block("Evidence and missing records", { groups: e.groups, offTask: e.offTask })}`;
}
function lane(r: Run) {
  const done = step >= r.trace.length;
  const shown = r.trace.slice(0, step);
  const input = shown.reduce((n, s) => n + ((s.usage ?? s.proxy)?.input ?? 0), 0);
  const output = shown.reduce((n, s) => n + ((s.usage ?? s.proxy)?.output ?? 0), 0);
  const steps = shown
    .map((s, i) => {
      const call = s.actions
        .map((a) => {
          const hits = a.matches
            ? `<div class="hits">${a.matches.map((n) => `<code>${safe(n)}</code>`).join("") || "No hits"}</div>`
            : "";
          const detail =
            v2 && a.args && !a.query
              ? `<details class="args"><summary>Arguments and records</summary><pre>${safe(JSON.stringify({ args: a.args, recordIds: a.records }, null, 2))}</pre></details>`
              : "";
          return `<div class="action"><code>${safe(a.name)}</code>${a.error ? ` · ${safe(a.errorDetail ?? "error")}` : ""}${a.query ? `<p>“${safe(a.query)}”</p>${hits}` : ""}${detail}</div>`;
        })
        .join("");
      const action =
        call || `<b>${r.error && i === r.trace.length - 1 ? safe(r.error) : "Return answer"}</b>`;
      const message = s.assistant
        ? `<details class="args reply"><summary>Assistant message</summary><pre>${safe(JSON.stringify(s.assistant, null, 2))}</pre></details>`
        : "";
      const u = s.usage ?? s.proxy;
      return `<li><div class="step-title"><b>Turn ${i + 1}</b><span>${s.schemas} schema${s.schemas === 1 ? "" : "s"} · ${u ? number(u.input + u.output) : "?"} tokens</span></div>${message}${action}</li>`;
    })
    .join("");
  el(r.mode).innerHTML =
    `<div class="row"><h3>${mode(r.mode)}</h3><span class="result">${done ? (r.error ? "Error" : r.match ? (live ? "Match" : "Check passed") : "Miss") : "In progress"}</span></div>
 <div class="count">${number(input)} in &nbsp;+&nbsp; ${number(output)} out &nbsp;·&nbsp; ${done ? time(r.elapsedMs) : "…"}</div>${done ? inspected(r) : ""}<ol>${steps}</ol>
 ${!v2 && done && r.differences?.length ? `<p class="diff">Mismatched fields · ${r.differences.map(safe).join(", ")}</p>` : ""}`;
}
function renderPair() {
  el("pair-label").textContent = `${size} tools · ${live ? "Live capture" : "Scripted run"}`;
  el("prompt").textContent = topic.question;
  for (const r of pair()) lane(r);
  el("replay").textContent = timer ? "Ⅱ Pause" : "▶ Replay";
  el("next").textContent = step >= steps() ? "Step →" : `${step} / ${steps()} →`;
}
function pause() {
  if (timer !== undefined) window.clearInterval(timer);
  timer = undefined;
}
function showAll() {
  pause();
  step = Infinity;
  renderPair();
}
el("replay").onclick = () => {
  if (timer) {
    pause();
    renderPair();
    return;
  }
  if (step >= steps()) step = 1;
  timer = window.setInterval(() => {
    step++;
    if (step >= steps()) pause();
    renderPair();
  }, 1350);
  renderPair();
};
el("reset").onclick = showAll;
el("next").onclick = () => {
  pause();
  step = step >= steps() ? 1 : step + 1;
  renderPair();
};
el("sizes").innerHTML = grid
  .map((g) => `<button type="button" data-size="${g.size}" aria-label="${g.size} tools">${g.size}</button>`)
  .join("");
function update() {
  for (const btn of document.querySelectorAll<HTMLButtonElement>("#sizes button"))
    btn.setAttribute("aria-pressed", String(Number(btn.dataset.size) === size));
  plot();
  overview();
  showAll();
}
function choose(e: MouseEvent) {
  const n = Number((e.target as HTMLElement).dataset.size);
  if (plan.sizes.includes(n)) {
    size = n;
    update();
  }
}
el("sizes").onclick = choose;
el("chart").onclick = choose;
el("metrics").onclick = (e) => {
  const btn = e.target as HTMLButtonElement;
  if (!btn.dataset.metric) return;
  metric = btn.dataset.metric as typeof metric;
  for (const item of el("metrics").querySelectorAll("button"))
    item.setAttribute("aria-pressed", String(item === btn));
  plot();
  overview();
};
el("download").onclick = () => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify({ study, summary }, null, 2)], { type: "application/json" }),
  );
  link.download = `EXP-003-${v2 ? "v2-" : ""}${study.kind}.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
new ResizeObserver(plot).observe(el("chart"));
update();
