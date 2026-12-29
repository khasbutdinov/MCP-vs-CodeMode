import type { Study, Summary, Attempt } from "../src/study";
import type { Arm } from "../src/policy";

const el = (id: string) => document.getElementById(id) as HTMLElement;
const { study, summary }: { study: Study; summary: Summary } = JSON.parse(el("data").textContent || "{}");
const { topics, rates } = study.plan;
const { off, on, comparison } = summary;
const live = study.kind !== "control";
const pilot = study.kind === "live" && study.plan.version === "v1";
const bounded = (action: Attempt["trace"][number]["actions"][number]) =>
  pilot && action.name === "slack.get_channel_history" && String(action.args?.oldest).includes("T");
const affected = new Set(
  study.runs.filter((r) => r.trace.some((t) => t.actions.some(bounded))).map((r) => r.pair),
);
const safe = (v: unknown) =>
  String(v)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const num = (x: number) => x.toLocaleString("en-US", { maximumFractionDigits: 0 });
const money = (n: number) => `$${n.toFixed(5)}`;
const pct = (n: number | null) => (n === null ? "—" : `${(n * 100).toFixed(1)}%`);
const seconds = (ms: number) => `${(ms / 1000).toFixed(2)} s`;
const pretty = (v: unknown) => safe(JSON.stringify(v, null, 2));
const label = (a: Arm) => (a === "on" ? "Cache on" : "Cache off");
const row = (name: string, a: string | number, b: string | number) =>
  `<tr><td>${name}</td><td>${a}</td><td>${b}</td></tr>`;
const head = `<thead><tr><th>Whole batch</th><th class="off">Cache off</th><th class="on">Cache on</th></tr></thead>`;
el("kind").textContent =
  study.kind === "fixture" ? "Synthetic API test" : live ? study.plan.model : "Offline control";
el("rev").textContent = study.revision.slice(0, 12);
const verdict = {
  no_observed_reuse: "No cache reads observed",
  no_correct_answers: "Neither arm returned a correct answer",
  lower_accuracy: "Fewer correct answers with caching",
  no_cost_saving: "No cost saving",
  lower_cost_at_equal_or_higher_accuracy: "Lower cost with at least as many observed matches",
};
el("headline").innerHTML = comparison
  ? `<div class="cap">Total cost · 24 pairs</div><strong>${pct(Math.abs(comparison.savings))} ${comparison.savings >= 0 ? "less" : "more"}</strong><p>${verdict[comparison.verdict as keyof typeof verdict]}. Estimated spend across both arms was ${money(comparison.totalUsd)}.</p>${affected.size ? `<p>Audit · A Slack date filter hid evidence in ${affected.size} pairs. Original scores shown.</p>` : ""}`
  : `<div class="cap">Scripted checks · 24 pairs</div><strong>${off.correct + on.correct} / 48 passed</strong><p>The same script used both cache policies. Cost, latency and cache hits await a paid run.</p>`;
const a = off.observed,
  b = on.observed;
const both = (name: string, k: string) => row(name, pct(off.scores[k]), pct(on.scores[k]));
el("totals").innerHTML = `<table>${head}<tbody>
${a && b ? row("Estimated cost", money(a.estimatedUsd), money(b.estimatedUsd)) + row("Token hit rate", pct(a.readShare), pct(b.readShare)) + row("Median time", seconds(a.medianMs), seconds(b.medianMs)) : ""}
${row(live ? "Correct" : "Checks passed", `${off.correct} / 24`, `${on.correct} / 24`)}
${row(live ? "Model requests" : "Scripted turns", off.turns, on.turns)}
${row("MCP calls", off.toolCalls, on.toolCalls)}
${row("Tool errors", off.toolErrors, on.toolErrors)}
</tbody></table>`;
if (a && b) {
  const counts = (arm: Arm) => {
    const steps = study.runs.filter((r) => r.arm === arm).flatMap((r) => r.trace);
    const batches = steps.filter((t) => t.actions.length);
    return {
      batches: batches.length,
      singles: batches.filter((t) => t.actions.length === 1).length,
      density: batches.length
        ? (batches.reduce((s, t) => s + t.actions.length, 0) / batches.length).toFixed(2)
        : "—",
      answers: steps.filter((t) => !t.actions.length && t.assistant?.content).length,
      average: seconds(steps.reduce((s, t) => s + (t.elapsedMs ?? 0), 0) / steps.length),
    };
  };
  const left = counts("off"),
    right = counts("on");
  const audit = `<details class="sheet" id="audit"><summary>Request audit · ${off.turns} vs ${on.turns} model requests</summary>
    <p>One model response can request several MCP calls. Each batch needs another model turn to use its results. A run can reach its limit before the final answer.</p>
    <div class="scroll"><table>${head}<tbody>
    ${row("Turns requesting tools", left.batches, right.batches)}
    ${row("Turns returning an answer", left.answers, right.answers)}
    ${row("Turns requesting just one tool call", left.singles, right.singles)}
    ${row("MCP calls per tool batch", left.density, right.density)}
    ${row("Mean time per model request", left.average, right.average)}
    ${row("Median time per task", seconds(a.medianMs), seconds(b.medianMs))}
    </tbody></table></div>
    <p>Request time includes the network and the complete response. The agents selected their own tools and output lengths. The timing comparison covers those runs and cannot isolate cache latency.</p>
    ${
      pilot
        ? `<p>In pair 4, On split the first seven calls into three batches and repeated four calls. In pair 9, the Slack fixture returned an empty history for a valid date range. Both original traces and scores are preserved.</p>
    <p><button data-jump="4">Inspect batching · Pair 4</button> <button data-jump="9">Inspect Slack · Pair 9</button></p>`
        : ""
    }
    </details>`;
  const extra = `<details class="sheet" id="billing"><summary>Cost, reuse and accuracy</summary><div class="scroll"><table>${head}<tbody>
 ${row("Input", num(a.input), num(b.input))}
 ${row("Ordinary input", num(a.ordinary), num(b.ordinary))}
 ${row("Cache writes", num(a.write), num(b.write))}
 ${row("Cache reads", num(a.read), num(b.read))}
 ${row("Output", num(a.output), num(b.output))}
 ${row("Request hit rate", pct(a.hitRate), pct(b.hitRate))}
 ${row("Opening turns · token hit rate", pct(a.initial.readShare), pct(b.initial.readShare))}
 ${row("Later turns · token hit rate", pct(a.followup.readShare), pct(b.followup.readShare))}
 ${row("Round 1 · token hit rate", pct(a.firstRound.readShare), pct(b.firstRound.readShare))}
 ${row("Rounds 2–6 · token hit rate", pct(a.laterRounds.readShare), pct(b.laterRounds.readShare))}
 ${row("Same traffic at ordinary rates", money(a.sameTrafficUncachedUsd), money(b.sameTrafficUncachedUsd))}
 ${both("Tool selection", "toolSelection")}
 ${both("Data completeness", "dataCompleteness")}
 ${both("Calculation", "calculation")}
 ${both("Final answer", "finalAnswer")}
 ${summary.questions.map((q, i) => row(safe(topics[i].title), `${q.off.correct}/6`, `${q.on.correct}/6`)).join("")}
 </tbody></table></div></details>`;
  document.querySelector(".readout")?.insertAdjacentHTML("afterend", audit + extra);
}
const select = el("task") as HTMLSelectElement;
topics.forEach((q, i) => {
  select.add(new Option(`0${i + 1}  /  ${q.title}`, q.id));
});
let round = 1,
  step = 0;
const details = (title: string, value: unknown) =>
  `<details><summary>${title}</summary><pre>${pretty(value)}</pre></details>`;
const dot = (arm: Arm) => `<span class="dot ${arm}"></span>`;
function renderLane(r: Attempt, max: number) {
  const t = r.trace[step],
    u = t?.request.receipt;
  const policy = r.arm === "off" ? "Explicit · no breakpoints" : "Implicit · 30 min";
  const volume = t ? (u?.input ?? t.request.estimatedInput) : 0;
  const segment = (s: string, n: number) =>
    `<i class="${s}" style="width:${max ? (100 * n) / max : 0}%"></i>`;
  const totals = u
    ? `<div class="counts"><span>Read <b>${num(u.read)}</b></span><span>Write <b>${num(u.write)}</b></span><span>Output <b>${num(u.output)}</b></span><span>Time <b>${seconds(t.elapsedMs ?? 0)}</b></span></div>`
    : "";
  const groups = r.evaluation?.metrics;
  const calls = t?.actions
    .map(
      (c) =>
        `<details class="call"><summary><code>${safe(c.name)}</code><span>${bounded(c) ? "Date filter bug" : c.error ? "Error" : `${c.records?.length ?? 0} IDs`}</span></summary>${bounded(c) ? "<p>This call returned zero messages. Replaying the same dates with the corrected filter returns four.</p>" : ""}<pre>${pretty({ arguments: c.args, recordIds: c.records, error: c.errorDetail })}</pre></details>`,
    )
    .join("");
  el(r.arm).innerHTML =
    `<div class="line"><h3>${dot(r.arm)}${label(r.arm)}</h3><span class="policy">${policy}</span></div>
 <div class="ruler"><span>${r.trace.length} turns · MCP calls per turn</span><b>${r.elapsedMs === null ? "" : seconds(r.elapsedMs)}</b></div>
 <div class="timeline">${r.trace.map((item, index) => `<button data-turn="${index}" aria-pressed="${index === step}" aria-label="Turn ${index + 1}, ${item.actions.length} tool calls">${item.actions.length || (item.assistant?.content ? "Answer" : "Stop")}</button>`).join("")}</div>
 ${
   t
     ? `<div class="ruler"><span>${live ? "Input tokens" : "Local token estimate"}</span><b>${num(volume)}</b></div>
 <div class="bar">${u ? segment("ordinary", u.input - u.read - u.write) + segment("written", u.write) + segment("reused", u.read) : segment("estimate", volume)}</div>${totals}
 <div class="cap">Turn ${step + 1} · ${t.schemas} tool schemas</div>
 <div class="calls">${calls || `<p>${t.assistant?.content ? "Return answer" : safe(r.error ?? "No actions")}</p>`}</div>
 ${details(live ? "Assistant message" : "Scripted message", t.assistant)}
 ${t.request.messages ? details("All message parts", t.request.messages) : ""}
 ${details("Request settings", { prompt_cache_options: study.plan.options[r.arm], normalizedRequestHash: t.request.digest, status: t.request.status })}`
     : `<p>Attempt ended after turn ${r.trace.length}.</p>`
 }
 <div class="ruler result"><b>Final result</b><b>${r.error ? safe(r.error) : r.match ? (live ? "Match" : "Passed") : "Miss"}</b></div>
 ${
   groups
     ? `<div class="quality">${Object.values(groups)
         .map((v, i) => `<div>${["Selection", "Data", "Calculation", "Answer"][i]}<b>${pct(v)}</b></div>`)
         .join("")}</div>`
     : ""
 }
 ${details(live ? "Final answer" : "Scripted answer", r.answer)}
 ${details("Scoring details", r.evaluation)}`;
}
function draw() {
  const topic = topics[select.selectedIndex];
  const pair = study.runs.filter((r) => r.id === topic.id && r.round === round);
  const n = Math.max(...pair.map((r) => r.trace.length));
  step = Math.min(step, n - 1);
  el("step").textContent = `${step + 1} / ${n}`;
  (el("prev") as HTMLButtonElement).disabled = step === 0;
  (el("next") as HTMLButtonElement).disabled = step === n - 1;
  el("question").textContent = topic.question;
  el("order").textContent = `Pair ${pair[0].pair} · ${label(pair[0].arm)} first`;
  for (const button of document.querySelectorAll<HTMLButtonElement>("#rounds button"))
    button.setAttribute("aria-pressed", String(Number(button.textContent) === round));
  const requests = pair.map((r) => r.trace[step]?.request);
  const max = Math.max(...requests.map((t) => t?.receipt?.input ?? t?.estimatedInput ?? 0));
  for (const r of pair) renderLane(r, max);
  const note = requests.some((r) => !r)
    ? "Only one arm made a request on this turn."
    : requests[0]?.digest === requests[1]?.digest
      ? "Same request except cache mode."
      : "Request bodies differ. Tool call IDs alone can change the digest.";
  el("note").innerHTML =
    `<b>${note}</b> ${live ? '<span class="legend"><i class="ordinary"></i> Ordinary <i class="written"></i> Written <i class="reused"></i> Read</span>' : "Bars estimate serialized request size locally. No cache reads or writes were simulated."}`;
}
for (const arm of ["off", "on"]) {
  el(arm).onclick = (event) => {
    const turn = (event.target as HTMLElement).dataset.turn;
    if (turn === undefined) return;
    step = Number(turn);
    draw();
    el(arm).querySelector<HTMLButtonElement>(`[data-turn="${step}"]`)?.focus({ preventScroll: true });
  };
}
for (let i = 1; i <= study.plan.rounds; i++) {
  const button = document.createElement("button");
  button.textContent = String(i);
  button.onclick = () => {
    round = i;
    step = 0;
    draw();
  };
  el("rounds").append(button);
}
select.onchange = () => {
  step = 0;
  draw();
};
el("next").onclick = () => {
  step++;
  draw();
};
el("prev").onclick = () => {
  step--;
  draw();
};
const amount = (r: Attempt) => {
  if (!live) return `${String(r.trace.flatMap((t) => t.actions).length)} calls`;
  return money(
    r.trace.reduce((s, t) => {
      const u = t.request.receipt;
      if (!u) return s;
      return (
        s +
        ((u.input - u.read - u.write) * rates.ordinary +
          u.read * rates.read +
          u.write * rates.write +
          u.output * rates.output) /
          1e9
      );
    }, 0),
  );
};
el("pairs").innerHTML =
  `<table><thead><tr><th>Pair / Question</th><th>Round</th><th>Cache off</th><th>Cache on</th></tr></thead><tbody>${study.runs
    .filter((r) => r.arm === "off")
    .map((r) => {
      const other = study.runs.find((s) => s.arm === "on" && s.pair === r.pair) as Attempt;
      return `<tr><td><button data-pair="${r.pair}">${r.pair} · ${safe(topics.find((t) => t.id === r.id)?.title)}${affected.has(r.pair) ? " · Slack filter" : ""}</button></td><td>${r.round}</td>${[r, other].map((row) => `<td>${amount(row)} · ${row.match ? "Pass" : "Miss"}${live ? `<br>${row.trace.length} turns · ${seconds(row.elapsedMs ?? 0)}` : ""}</td>`).join("")}</tr>`;
    })
    .join("")}</tbody></table>`;
function jump(id: number, turn = 0) {
  const r = study.runs.find((s) => s.pair === id);
  if (r) {
    select.value = r.id;
    step = turn;
    round = r.round;
    draw();
    select.focus();
    el("task").scrollIntoView({ block: "center" });
  }
}
el("pairs").onclick = (e) => jump(Number((e.target as HTMLElement).dataset.pair));
for (const button of document.querySelectorAll<HTMLButtonElement>("[data-jump]")) {
  const id = Number(button.dataset.jump);
  button.onclick = () => jump(id, id === 9 ? 1 : 0);
}
el("prices").textContent =
  `${study.plan.model} · Standard USD rates per million tokens. Input $${rates.ordinary / 1000}, read $${rates.read / 1000}, write $${rates.write / 1000}, output $${rates.output / 1000}. The same-traffic estimate reprices the observed traffic without cache discounts or premiums.`;
el("download").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify({ study, summary }, null, 2)], { type: "application/json" }),
  );
  a.download = `EXP-004-${study.kind}.json`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
draw();
