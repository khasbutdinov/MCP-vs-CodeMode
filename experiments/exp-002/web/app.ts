import type { Method, Namespace } from "../src/contract";
import type { Pair, Measurement, Span } from "../src/run";
import type { Snapshot } from "../src/site";
import { icon } from "./icons";
import { mediumMetrics } from "./medium";

const get = (id: string) => document.getElementById(id) as HTMLElement;
const all = (query: string) => document.querySelectorAll<HTMLElement>(query);
const html = (value: unknown) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const data: Snapshot = JSON.parse(get("snapshot").textContent || "");
const live = data.mode === "live";
const hard = data.scenarios[0].id.startsWith("hard-");
const medium = data.scenarios[0].id.startsWith("medium-");
const extended = medium || hard;
const repeated = medium && live;
const rerunRecorded =
  extended && live && data.pairs[0].measurements.directMcp.trace.some((s) => s.maxOutput !== undefined);
const online = !live && location.protocol === "http:";
const dialog = get("dialog") as HTMLDialogElement;
const names: Record<Namespace, string> = {
  stripe: "Stripe",
  github: "GitHub",
  linear: "Linear",
  slack: "Slack",
  telemetry: "Telemetry",
};
const methods: Method[] = ["directMcp", "a2aMcp"];
const label = { directMcp: "Direct MCP", a2aMcp: "A2A + MCP" };
const tasks = extended
  ? data.scenarios.map((s) => ("label" in s ? s.label : s.title))
  : ["Q4 refunds", "PR checks", "Incident", "Churn risk"];
const steps = ["Question", "Routing", "MCP calls", "Evidence", "Answer"];
const stepDescriptions = [
  "Both methods start with the same question and scoring rules.",
  "A selects tools. B sends assignments to specialists via A2A.",
  "Both methods query the shared MCP server.",
  "A receives records directly. In B, specialists return facts with record IDs.",
  "The EXP-001 scorer checks both answers against the reference.",
];
let index = 0,
  round = 0,
  step = 4,
  playing = false,
  tab = "calls",
  timer = 0;
const runsFor = (i: number) => data.pairs.filter((p) => p.scenarioId === data.scenarios[i].id);
const selected = () => (repeated ? runsFor(index)[round] : data.pairs[index]);
const side = (method: Method) => (method === "directMcp" ? "a" : "b");
const roleName = (role: string) =>
  ({ coordinator: "Coordinator", direct: "Agent", ...names })[role as Namespace] || role;
const calls = (m: Measurement) => m.trace.filter((s) => s.wire || s.kind === "model");
const tokens = (m: Measurement) => (m.billedInputTokens ?? 0) + (m.billedOutputTokens ?? 0);
const maxMs = () =>
  Math.ceil(
    Math.max(
      ...methods.flatMap((method) =>
        selected().measurements[method].trace.map((s) => s.startMs + s.durationMs),
      ),
    ),
  );
const fmt = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });
const badge = (m: Method) => `<span class="badge ${side(m)}">${side(m).toUpperCase()}</span>`;

function modal(title: string, body: string) {
  get("dialog-title").textContent = title;
  get("body").innerHTML = body;
  if (!dialog.open) dialog.showModal();
  get("body").scrollTop = 0;
}

function diagram(m: Measurement, b: boolean) {
  const sources = [
    ...new Set(
      m.trace
        .filter((t) => t.kind === "mcp" || t.kind === "a2a")
        .map((s) => s.name.split(".")[0] as Namespace),
    ),
  ].sort();
  const y = b ? 166 : 130;
  const line = (
    path: string,
    stage: number,
    dotted = false,
  ) => `<path d="${path}" class="wire ${step >= stage ? "done" : ""} ${dotted ? "dotted" : ""}"/>
    ${stage === step || step === 3 ? `<path class="pulse ${step === 3 ? "return" : ""}" d="${path}"/>` : ""}`;
  function route(x: number, y1: number, xx: number, y2: number) {
    const mid = (y1 + y2) / 2;
    return `M ${x} ${y1} C ${x} ${mid + 10}, ${xx} ${mid - 10}, ${xx} ${y2}`;
  }
  function node(k: string, x: number, yy: number, cls: string, body: string, active: boolean, title: string) {
    return `<button data-node="${k}" style="left:${x / 5.6}%;top:${yy / 2.66}%" class="node ${cls} ${active ? "active" : ""}" title="${title}">${body}</button>`;
  }
  let wires = b ? "" : line("M280 35V130", 1);
  let nodes = node(
    "agent",
    280,
    32,
    "lead",
    icon(b ? "team" : "bot", 20) + (b ? "Coordinator" : "Agent"),
    true,
    "View available actions",
  );
  nodes += node(
    "server",
    280,
    y,
    "server",
    `${icon("server", 17)}MCP server <small>32</small>`,
    step >= 2,
    "View MCP calls",
  );
  for (const [i, ns] of sources.entries()) {
    const x = sources.length === 2 ? 157 + i * 246 : (560 * (i + 0.5)) / sources.length;
    const count = m.trace.filter((t) => t.kind === "mcp" && t.name.startsWith(`${ns}.`)).length;
    if (b) {
      wires += line(route(280, 32, x, 99), 1, true);
      if (count) wires += line(route(x, 99, 280, y), 2);
      nodes += node(
        `worker-${ns}`,
        x,
        99,
        "worker",
        icon("bot", 16) + names[ns],
        step >= 1,
        `${names[ns]} specialist`,
      );
    }
    if (!count) continue;
    wires += line(route(280, y, x, 232), 2);
    nodes += node(
      ns,
      x,
      232,
      "source",
      `${icon(ns, 21) + names[ns]}<small>×${count}</small>`,
      step >= 2,
      `${names[ns]} calls`,
    );
  }
  return `<div class="canvas ${sources.length > 3 ? "dense" : ""}">
    <svg viewBox="0 0 560 266" preserveAspectRatio="none" class="links" aria-hidden="true">${wires}</svg>
    ${nodes}<span class="path-key ${b ? "a2a" : ""}">${b ? "A2A" : "MCP"}</span>
    ${b ? '<span class="path-key mcp">MCP</span>' : ""}
  </div>`;
}

function card(method: Method) {
  const m = selected().measurements[method];
  const b = method === "a2aMcp";
  const complete = step === 4;
  const state = complete
    ? m.match
      ? "Match"
      : m.error === "tool_limit"
        ? "Tool limit"
        : m.error
          ? "Error"
          : "Miss"
    : steps[step];
  const stats = [
    [
      "Time",
      complete
        ? live
          ? `${(m.latencyMs / 1000).toFixed(2)}<small> s</small>`
          : `${m.latencyMs}<small> ms</small>`
        : "—",
    ],
    ["MCP calls", step >= 2 ? m.mcpCalls : 0],
    ["A2A messages", step >= 1 ? m.a2aCalls : 0],
    ["Tokens", live && complete ? fmt(tokens(m)) : "—"],
  ];
  return `<article data-method="${method}" class="card ${side(method)}">
    <div class="card-head">${badge(method)}<h2>${label[method]}</h2>
    <button class="state ${complete ? (m.match ? "ok" : "miss") : ""}" data-checks="true" title="View scoring details">${complete && m.match ? icon("check", 15) : ""}${state}</button></div>
    ${diagram(m, b)}
    <div class="kpis">${stats.map(([name, val]) => `<div><span>${name}</span><b>${val}</b></div>`).join("")}</div>
  </article>`;
}

function render() {
  all("[data-case]").forEach((el, i) => {
    el.setAttribute("aria-pressed", String(i === index));
  });
  get("question").textContent = data.scenarios[index].question;
  if (repeated) {
    all("[data-round]").forEach((el, i) => {
      el.setAttribute("aria-pressed", String(i === round));
    });
    const s = data.report.scenarios[index];
    get("sequence").textContent =
      `${selected().order === "AB" ? "Direct first" : "Team first"} · Direct ${s.directMcp.matches}/${s.pairs} matches · Team ${s.a2aMcp.matches}/${s.pairs} matches`;
  }
  if (live && extended) {
    for (const method of methods) {
      const row = selected().measurements[method];
      if (!row.match || !row.missingSystems.length) continue;
      const note = document.createElement("span");
      note.className = "coverage-note";
      note.textContent = `${label[method]} matched the reference without a successful call to ${row.missingSystems.map(roleName).join(", ")}.`;
      get("question").append(note);
    }
  }
  get("pair").innerHTML = methods.map(card).join("");
  get("play").innerHTML =
    icon(playing ? "pause" : "play", 16) +
    (playing ? "Pause" : step < 4 && step > 0 ? "Resume" : "Play trace");
  get("step-counter").textContent = `${step + 1} / 5`;
  (get("prev") as HTMLButtonElement).disabled = step === 0;
  (get("next") as HTMLButtonElement).disabled = step === 4;
  get("track").innerHTML = steps
    .map(
      (s, i) =>
        `<button data-step="${i}" aria-label="${s}" title="${stepDescriptions[i]}" aria-pressed="${step === i}" class="${step >= i ? "passed" : ""}"><i></i><span>${s}</span></button>`,
    )
    .join("");
  get("track").style.setProperty("--progress", `${step * 25}%`);
  details();
}

function traceList(method: Method, spans: Span[], scale = maxMs()) {
  return `<div class="trace ${side(method)}">${spans
    .map((s) => {
      const part = s.kind === "model" ? "LLM" : s.kind === "a2a" ? "A2A" : "MCP";
      const title =
        s.kind === "model"
          ? `${roleName(s.actor)} · ${s.name}`
          : s.kind === "a2a"
            ? `SendMessage → ${roleName(s.name)}`
            : s.name;
      const left = (s.startMs / scale) * 100;
      const current = (step === 1 && s.kind === "a2a") || (step === 2 && s.kind === "mcp");
      return `<button class="event ${current ? "current" : ""} ${s.error ? "failed" : ""}" data-span="${s.id}" data-side="${method}" title="View call details">
      <span class="proto ${part === "A2A" ? "outlined" : ""}">${part}</span>
      <code>${html(title)}${s.error ? ` · ${html(s.error)}` : ""}</code><span class="lane"><i style="left:${left}%;width:${(s.durationMs / scale) * 100}%"></i></span>
      <span class="ms">${s.durationMs >= 1000 ? `${(s.durationMs / 1000).toFixed(2)} s` : `${s.durationMs.toFixed(2)} ms`}</span>${icon("arrow", 14)}</button>`;
    })
    .join("")}</div>`;
}

function heading(method: Method, aside: string) {
  return `<div class="section-head">${badge(method)}<h3>${label[method]}</h3><span>${aside}</span></div>`;
}
function answer(method: Method) {
  const row = selected().measurements[method];
  if (live) {
    const fields = [
      ["Reference", row.match ? "Match" : "Miss"],
      ["Terminal error", row.error ?? "None"],
      ["Fields that differed", row.mismatchedFields?.join(", ") || "—"],
      ...(extended
        ? [
            ["Final answer", row.error ? "None" : "Received"],
            [
              "Incomplete delegations",
              row.trace
                .filter((s) => s.kind === "a2a" && s.error)
                .map((s) => `${roleName(s.name)} (${s.error})`)
                .join(", ") || "None",
            ],
            ...(rerunRecorded
              ? [
                  [
                    "Final answer with tools disabled",
                    row.trace.some((s) => s.finalOnly && s.name === "answer") ? "Yes" : "No",
                  ],
                ]
              : []),
            [
              "Failed MCP tools",
              row.trace
                .filter((s) => s.kind === "mcp" && s.error)
                .map((s) => s.name)
                .join(", ") || "None",
            ],
            [
              "Expected systems without a successful call",
              row.missingSystems.map(roleName).join(", ") || "None",
            ],
          ]
        : [
            ["Slack evidence", row.slackEvidence === null ? "—" : row.slackEvidence ? "Pass" : "Fail"],
            ["Top 10 order", row.rankOrder === null ? "—" : row.rankOrder ? "Pass" : "Fail"],
          ]),
      ["Input tokens", fmt(row.billedInputTokens ?? 0)],
      ["Output tokens", fmt(row.billedOutputTokens ?? 0)],
      ["Model requests", `${row.modelCalls} / ${data.limits?.turns}`],
      ["MCP calls and delegations", `${row.mcpCalls + row.a2aCalls} / ${data.limits?.toolCalls}`],
      ["Systems with successful calls", row.coverage.map((ns) => names[ns]).join(", ") || "None"],
    ];
    return `<div class="block answer">${heading(method, selected().order)}<table><tbody>${fields.map(([k, v]) => `<tr><th>${k}</th><td>${html(v)}</td></tr>`).join("")}</tbody></table></div>`;
  }
  const a = row.demoAnswer;
  if (!a) return "No answer";
  if (extended) {
    const renderValue = (v: unknown): string => {
      if (Array.isArray(v)) return v.length ? v.map(renderValue).join("<br>") : "None";
      if (v && typeof v === "object")
        return Object.entries(v)
          .map(([k, val]) => `<strong>${html(k)}</strong> ${renderValue(val)}`)
          .join(" · ");
      return html(v);
    };
    const lines = Object.entries(a)
      .map(([key, value]) => `<tr><th>${html(key)}</th><td>${renderValue(value)}</td></tr>`)
      .join("");
    return `<div class="block answer">${heading(method, "Scripted control")}<table><tbody>${lines}</tbody></table>
      <details><summary>Final JSON</summary><pre>${html(JSON.stringify(a, null, 2))}</pre></details></div>`;
  }
  const summary = [
    `${a.atRiskAccountCount} of ${a.refundedAccountCount} accounts · $${fmt(Number(a.revenueAtRiskUsd))} ARR at risk`,
    `${a.flaggedCount} PRs with failing CI and stale linked issues`,
    `${a.culpritDeployId} → ${a.culpritSha} · Slack ${a.slackCorroborated ? "confirmed" : "did not confirm"}`,
    `Top 10 of ${a.accountCount} accounts`,
  ][index];
  const check =
    row.slackEvidence !== null
      ? `Slack links ${row.slackEvidence ? "verified" : "mismatched"}`
      : row.rankOrder !== null
        ? `Rank order ${row.rankOrder ? "correct" : "incorrect"}`
        : "";
  const grid = (
    headers: string[],
    rows: unknown[][],
  ) => `<table><thead><tr>${headers.map((k) => `<th>${k}</th>`).join("")}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((v) => `<td>${html(v)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  let fields = "";
  if (Array.isArray(a.accounts)) {
    fields = grid(
      ["Account", "ARR, $", "P1/P2 bugs", "At risk"],
      a.accounts.map((c) => [c.name, fmt(c.arrUsd), c.openHighBugCount, c.atRisk ? "Yes" : "No"]),
    );
    fields += `<details><summary>Slack evidence</summary>${a.accounts
      .flatMap((c) =>
        c.slackThreads.map(
          (ref: { channel: string; thread_ts: string }) =>
            `<p>${html(c.name)}<br><code>#${html(ref.channel)} · ${html(ref.thread_ts)}</code></p>`,
        ),
      )
      .join("")}</details>`;
  } else if (Array.isArray(a.flagged)) {
    fields = grid(
      ["PR", "Title", "Issue"],
      a.flagged.map((pr) => [pr.number, pr.title, pr.linkedIssue]),
    );
  } else if (Array.isArray(a.ranked)) {
    fields = grid(
      ["Rank", "Account", "Score"],
      a.ranked.map((c, i) => [i + 1, c.name, c.score]),
    );
  } else {
    fields = grid(
      ["Field", "Value"],
      [
        ["Error fingerprint", a.spikeFingerprint],
        ["Deployment", a.culpritDeployId],
        ["Commit", a.culpritSha],
      ],
    );
  }
  return `<div class="block answer">${heading(method, check)}<h4>${html(summary)}</h4>${fields}
      <details><summary>Final JSON</summary><pre>${html(JSON.stringify(a, null, 2))}</pre></details></div>`;
}
function compareLimits() {
  const previous = data.baseline20;
  if (!previous) return "";
  const rows = methods.map((method) => {
    const a = previous[method],
      b = data.report[method];
    const total = (r: typeof a) => fmt((r.billedInputTokens ?? 0) + (r.billedOutputTokens ?? 0));
    return `<tr><td>${label[method]}</td><td>${a.matches}/4 → ${b.matches}/4</td>
      <td>${a.modelCalls} → ${b.modelCalls}</td><td>${fmt(a.medianMs ?? 0)} → ${fmt(b.medianMs ?? 0)}</td>
      <td>${total(a)} → ${total(b)}</td></tr>`;
  });
  return `<div class="block results"><div class="scroll"><table>
    <thead><tr><th colspan="5">Model call limit per run · 20 → 40</th></tr>
    <tr><th>Method</th><th>Matches</th><th>Model calls</th><th>Median ms</th><th>Tokens</th></tr></thead>
    <tbody>${rows.join("")}</tbody></table></div>
    <p>Each pilot ran the same four tasks once per method. Calls and tokens are totals across all four tasks. The coordinator and specialists share one limit. The tables below show the 40-call pilot.</p></div>`;
}
function metrics() {
  if (data.comparison) return mediumMetrics(data, data.comparison);
  const rows = data.pairs.map(
    (p, i) =>
      `<tr><td><button data-select="${i}">${tasks[i]} ${icon("arrow", 13)}</button></td>${methods
        .map((method) => {
          const m = p.measurements[method];
          return `<td>${m.match ? "✓" : m.error ? "Error" : "×"}</td><td>${fmt(m.latencyMs)}</td><td>${m.mcpCalls}</td><td>${m.a2aCalls}</td>${live ? `<td>${m.modelCalls}</td><td>${fmt(tokens(m))}</td>` : ""}`;
        })
        .join("")}</tr>`,
  );
  const medians = methods.map((method) => {
    const ms = data.pairs.map((p) => p.measurements[method].latencyMs).sort((a, b) => a - b);
    return (ms[1] + ms[2]) / 2;
  });
  const count = (method: Method, key: "modelCalls" | "mcpCalls" | "a2aCalls") =>
    data.pairs.reduce((n, p) => n + p.measurements[method][key], 0);
  const heads = `<th>Match</th><th>ms</th><th>MCP</th><th>A2A</th>${live ? "<th>LLM</th><th>Tokens</th>" : ""}`;
  const comparison = live
    ? `<div class="block results"><div class="scroll"><table>
    <thead><tr><th>Method</th><th>Faster</th><th>Fewer tokens</th><th>Input</th><th>Output</th><th>Tokens per match</th><th>Errors</th><th>Est. USD</th></tr></thead>
    <tbody>${methods
      .map((method) => {
        const r = data.report[method];
        return `<tr><td>${label[method]}</td><td>${r.faster}/4</td><td>${r.fewerTokens}/4</td><td>${fmt(r.billedInputTokens ?? 0)}</td><td>${fmt(r.billedOutputTokens ?? 0)}</td><td>${r.tokensPerMatch === null ? "—" : fmt(r.tokensPerMatch)}</td><td>${r.errors}</td><td>${r.listUsd?.toFixed(4)}</td></tr>`;
      })
      .join("")}</tbody>
    </table></div><p>Costs use uncached list prices. Tokens per match include the cost of missed and failed attempts.</p></div>`
    : "";
  return `${compareLimits()}<div class="block results"><div class="scroll"><table>
    <thead><tr><th></th><th colspan="${live ? 6 : 4}" class="a">A · Direct MCP</th><th colspan="${live ? 6 : 4}" class="b">B · A2A + MCP</th></tr>
    <tr><th>Scenario</th>${heads.repeat(2)}</tr></thead><tbody>${rows.join("")}</tbody>
    <tfoot><tr><th>Total / median</th>${methods.map((m, i) => `<td>${data.pairs.filter((p) => p.measurements[m].match).length}/4</td><td>${fmt(medians[i])}</td><td>${count(m, "mcpCalls")}</td><td>${count(m, "a2aCalls")}</td>${live ? `<td>${count(m, "modelCalls")}</td><td>${fmt(data.pairs.reduce((sum, p) => sum + tokens(p.measurements[m]), 0))}</td>` : ""}`).join("")}</tr></tfoot>
    </table></div><p>${live ? "Four pairs, one per question. The last row shows median time and total calls and tokens. Counts include every specialist and every failed run." : "Eight scripted runs. The last row shows median time and total calls. Matches verify the test harness. Model accuracy and token usage require live requests."}</p></div>${comparison}`;
}

function details() {
  all("[data-tab]").forEach((el) => {
    el.setAttribute("aria-pressed", String(tab === el.dataset.tab));
  });
  get("context").textContent =
    tab === "metrics"
      ? `${data.pairs.length} pairs · ${2 * data.pairs.length} runs`
      : tab === "calls"
        ? `Shared scale 0–${maxMs()} ms`
        : live
          ? "Reference checks and usage"
          : "Structured JSON";
  get("details").innerHTML =
    tab === "metrics"
      ? metrics()
      : `<div class="pair">${methods
          .map((method) => {
            if (tab === "answers") return answer(method);
            const spans = calls(selected().measurements[method]);
            return `<section class="block">${heading(method, live ? `${selected().measurements[method].modelCalls} model requests` : `${spans.length} HTTP`)}${traceList(method, spans)}</section>`;
          })
          .join("")}</div>`;
}

function inspect(method: Method, key: string) {
  const row = selected().measurements[method];
  const agent = key === "agent",
    server = key === "server",
    worker = key.startsWith("worker-");
  const ns = key.replace("worker-", "") as Namespace;
  const a = method === "directMcp";
  const spans = calls(row).filter((s) =>
    agent
      ? s.kind === (a ? "mcp" : "a2a") || (s.kind === "model" && s.actor === (a ? "direct" : "coordinator"))
      : server
        ? s.kind === "mcp"
        : s.name.startsWith(`${ns}.`) ||
          (worker && (s.name === ns || (s.kind === "model" && s.actor === ns))),
  );
  const title = agent
    ? a
      ? "Agent"
      : "Coordinator"
    : server
      ? "Shared MCP server"
      : names[ns] + (worker ? " specialist" : "");
  const note = agent
    ? a
      ? "The agent chooses from 32 tools and returns the final JSON."
      : "The coordinator can ask five specialists for help. It combines their facts and record IDs into the final JSON."
    : server
      ? "Both methods share one server with the 32 original EXP-001 tools. Each call uses Streamable HTTP."
      : worker
        ? `This specialist can only use ${names[ns]} tools. It sends facts back to the coordinator over A2A.`
        : "All records come from the EXP-001 synthetic dataset. No external accounts are connected.";
  modal(title, `<p>${note}</p>${traceList(method, spans)}`);
}
function inspectSpan(method: Method, id: number) {
  const row = selected().measurements[method];
  const s = row.trace.find((t) => t.id === id);
  if (s?.kind === "model" && s.usage) {
    modal(
      `${roleName(s.actor)} · ${s.name}`,
      `<p>${html(data.model)}</p><dl><dt>Start</dt><dd>+${fmt(s.startMs)} ms</dd><dt>Duration</dt><dd>${fmt(s.durationMs)} ms</dd><dt>Input tokens</dt><dd>${fmt(s.usage.input)}</dd><dt>Cached input</dt><dd>${s.usage.cached === undefined ? "—" : fmt(s.usage.cached)}</dd><dt>Output tokens</dt><dd>${fmt(s.usage.output)}</dd>${s.maxOutput === undefined ? "" : `<dt>Output limit</dt><dd>${fmt(s.maxOutput)}</dd><dt>Tools enabled</dt><dd>${s.finalOnly ? "No" : "Yes"}</dd>`}<dt>Error</dt><dd>${html(s.error ?? "None")}</dd></dl>`,
    );
    return;
  }
  if (!s?.wire) return;
  const isTeam = s.kind === "a2a";
  const fields = [
    ["From", roleName(s.actor)],
    ["To", isTeam ? roleName(s.name) : "MCP server"],
    ["Protocol", (isTeam ? "A2A " : "MCP ") + s.wire.version],
    ["Method", s.wire.method],
    ["Status", `HTTP ${s.wire.status}`],
    ["Error", s.error],
    ["Start", `+${s.startMs} ms`],
    ["Duration", `${s.durationMs} ms`],
    [isTeam ? "Facts" : "Records", s.records],
    ["Sample IDs", s.ids?.join(", ")],
  ];
  const children = calls(row).filter((t) => t.parent === id);
  modal(
    isTeam ? `SendMessage → ${roleName(s.name)}` : s.name,
    `<dl>${fields
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => `<dt>${k}</dt><dd>${html(v)}</dd>`)
      .join("")}</dl>` +
      (children.length ? `<h3>Nested calls</h3>${traceList(method, children)}` : "") +
      (s.demoFacts?.length
        ? `<h3>Sample facts sent to the coordinator</h3><pre>${html(JSON.stringify(s.demoFacts, null, 2))}</pre>`
        : ""),
  );
}

function methodInfo() {
  const { discovery: d } = data;
  modal(
    "How EXP-002 works",
    `<p>${live ? "This replay uses paired recordings of actual OpenAI requests. The diagram groups calls by stage. The timeline shows measured durations relative to the start of each run. Tokens include input and output from all participants." : "This demo replays scripted actions over real HTTP connections to a local server. The animation slows down the steps. Open Calls for measured intervals."}</p>
    <h3>Shared conditions</h3><p>Both methods use the four ${medium ? "medium" : hard ? "hard" : "original"} questions, the same answer rules and the synthetic data frozen on December 25, 2026. Each method runs in its own context, one after the other.</p>
    <p>A can use all 32 tools. In B, the coordinator delegates to five specialists. GitHub, Linear and Stripe have seven tools each, Slack has five and Telemetry has six. The diagram shows the systems used in the selected run.</p>
    ${data.limits ? `<p>Each method gets up to ${data.limits.turns} model requests and ${data.limits.toolCalls} actions per question. Actions include both MCP calls and A2A delegations. The coordinator and all specialists share these limits.</p>` : ""}
    <h3>Scoring</h3><p>${extended ? "The EXP-001 comparison checks every structured field against a separate reference for each new task. Array order and a top-level prose summary do not affect the score. Open Task rules for the question’s exact requirements." : "The original matchesGroundTruth function compares structured fields and ignores array order and the prose summary. Separate checks cover the top ten ranking order and Slack thread references."}</p>
    ${repeated ? "<h3>Matched tasks</h3><p>Handoff and Watchlists collect independent lists. On-call and Review combine records from the same three sources in each domain. Every question ran four times, twice in each order. Only four distinct questions were tested. The repeats measure consistency on these questions.</p>" : ""}<h3>Service discovery</h3><p>Response time excludes these initial discovery requests.</p>
    <dl><dt>MCP ${d.protocol.mcp} · tools/list</dt><dd>${fmt(d.mcpMs)} ms</dd>
    <dt>A2A ${d.protocol.a2a} · 5 Agent Cards</dt><dd>${fmt(d.cardsMs)} ms</dd></dl>
    <h3>Model</h3><p>Live runs use GPT-5.4 mini (2026-03-17) for the direct agent, coordinator and all five specialists. This page cannot start a paid run.</p>`,
  );
}

function stop() {
  window.clearTimeout(timer);
  playing = false;
}
function jump(to: number) {
  stop();
  step = to;
  render();
}
function play() {
  if (playing) return jump(step);
  playing = true;
  if (step === 4) step = 0;
  if (matchMedia("(max-width:715px)").matches) get("pair").scrollIntoView({ block: "start" });
  function tick() {
    if (step === 4) stop();
    render();
    if (playing)
      timer = window.setTimeout(
        () => {
          step++;
          tick();
        },
        1500 / Number((get("speed") as HTMLSelectElement).value),
      );
  }
  tick();
}
function select(i: number) {
  index = i;
  jump(4);
}

async function rerun() {
  if (!online) return;
  stop();
  const i = index;
  const button = get("rerun") as HTMLButtonElement;
  button.disabled = true;
  try {
    const res = await fetch(`/api/run/${data.scenarios[i].id}`, { method: "POST" });
    if (!res.ok) throw Error();
    const pair: Pair = await res.json();
    data.pairs[i] = pair;
    if (index === i) {
      jump(4);
      play();
    }
  } catch {
    modal("Server unavailable", "<p>The new run failed. You can still replay the saved traces.</p>");
  } finally {
    button.disabled = false;
  }
}

function download() {
  const link = document.createElement("a");
  const { mode, seed, scenarios, discovery, pairs } = data;
  link.href = URL.createObjectURL(
    new Blob(
      [
        JSON.stringify(
          live
            ? { ...data, provider: "openai", phase: medium ? "medium" : hard ? "hard" : "pilot" }
            : { mode, seed, scenarios, discovery, pairs },
          null,
          2,
        ),
      ],
      {
        type: "application/json",
      },
    ),
  );
  link.download = `EXP-002-${medium ? "medium-" : hard ? "hard-" : ""}${data.baseline20 ? "40" : hard && rerunRecorded ? "rerun" : live ? "pilot" : "local"}-traces.json`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
all("[data-icon]").forEach((el) => {
  el.innerHTML = icon(el.dataset.icon || "");
});
get("scenarios").innerHTML = tasks
  .map((item, i) => `<button data-case="${i}"><code>0${i + 1}</code>${item}</button>`)
  .join("");
if (location.protocol === "http:") {
  const other = document.createElement("a");
  other.href = extended ? "/" : "/medium";
  other.textContent = extended ? "Original pilot" : "Medium tasks";
  const nav = document.querySelector("nav");
  nav?.prepend(other);
  if (!hard) {
    const link = document.createElement("a");
    link.href = "/hard";
    link.textContent = "Hard tasks";
    link.className = "extra-link";
    nav?.prepend(link);
  }
}
if (extended) {
  const group = medium ? "Medium" : "Hard";
  document.title = `EXP-002 · ${group} tasks · Direct MCP vs A2A + MCP`;
  const title = document.querySelector(".brand code");
  if (title) title.textContent = `EXP-002 / ${group}`;
  const lead = document.querySelector(".hero p");
  if (lead)
    lead.textContent = medium
      ? "Four tasks across two domains. Compare independent lists with decisions that combine records."
      : "Four harder tasks. Each combines records from four or five systems.";
  get("rules").hidden = false;
  get("rules").onclick = () => {
    const s = data.scenarios[index];
    if ("rules" in s)
      modal(
        s.title,
        `<p>${html(s.question)}</p><h3>Decision rules</h3><ul>${s.rules.map((r) => `<li>${html(r)}</li>`).join("")}</ul><h3>Required fields</h3><p>${html(s.format)}</p>`,
      );
  };
}
if (live) {
  document.body.classList.add("pilot");
  const lead = document.querySelector(".hero p");
  const { directMcp: a, a2aMcp: b, pairs: n } = data.report;
  if (lead)
    lead.textContent = `Direct MCP matched ${a.matches}/${n} answers in a median of ${fmt((a.medianMs ?? 0) / 1000)} s. A2A + MCP matched ${b.matches}/${n} in ${fmt((b.medianMs ?? 0) / 1000)} s.`;
  const status = document.querySelector(".status");
  if (status)
    status.innerHTML = `<span class="led"></span>${rerunRecorded ? `Hard · ${data.limits?.turns}-call limit` : hard ? "Hard tasks · First run" : "Recorded pilot"} · GPT-5.4 mini`;
  const footer = document.querySelector("footer");
  if (footer)
    footer.innerHTML = `OpenAI · ${html(data.model)} · One live pair per question. Replaying recorded calls is free.<span>Seed 20261225</span>`;
  const checks = document.querySelector("[data-tab=answers]");
  if (checks) checks.innerHTML = `${icon("braces")}Checks`;
  const metricsTab = document.querySelector("[data-tab=metrics]");
  if (metricsTab && (data.baseline20 || repeated)) metricsTab.innerHTML = `${icon("bars")}Metrics`;
  if (repeated) {
    get("rounds").hidden = false;
    get("repeats").innerHTML = runsFor(0)
      .map((_, i) => `<button data-round="${i}">Run ${i + 1}</button>`)
      .join("");
    get("summary-link").onclick = () => {
      tab = "metrics";
      details();
      document.querySelector(".tabs")?.scrollIntoView({ block: "start" });
    };
    if (status) status.innerHTML = `<span class="led"></span>Medium · ${n} pairs · GPT-5.4 mini`;
    if (footer)
      footer.innerHTML = `OpenAI · ${html(data.model)} · Four tasks, four paired runs each. Replay is free.<span>Seed 20261225</span>`;
  }
}
get("rerun").hidden = !online;
get("rerun").onclick = rerun;
get("play").onclick = play;
get("prev").onclick = () => jump(Math.max(0, step - 1));
get("next").onclick = () => jump(Math.min(4, step + 1));
get("method").onclick = methodInfo;
get("download").onclick = download;
get("close").onclick = () => dialog.close();
dialog.onclick = (e) => {
  if (e.target === dialog) dialog.close();
};
document.addEventListener("click", (event) => {
  const button = (event.target as Element).closest("button");
  if (!button) return;
  const d = button.dataset;
  if (d.case) select(Number(d.case));
  if (d.round) {
    round = Number(d.round);
    jump(4);
  }
  if (d.step) jump(Number(d.step));
  if (d.tab) {
    tab = d.tab;
    details();
  }
  if (d.checks) {
    tab = "answers";
    jump(4);
    document.querySelector(".tabs")?.scrollIntoView({ block: "start" });
  }
  if (d.select) {
    tab = "calls";
    const pair = data.pairs[Number(d.select)];
    const task = data.scenarios.findIndex((s) => s.id === pair.scenarioId);
    if (repeated) round = runsFor(task).indexOf(pair);
    select(task);
    get("scenarios").scrollIntoView({ block: "start" });
  }
  if (d.node) inspect(button.closest<HTMLElement>("[data-method]")?.dataset.method as Method, d.node);
  if (d.span) inspectSpan(d.side as Method, Number(d.span));
});
render();
