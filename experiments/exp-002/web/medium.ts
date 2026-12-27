import type { Snapshot } from "../src/site";
import type { Method } from "../src/contract";

type Comparison = NonNullable<Snapshot["comparison"]>;
type Group = Comparison["all"];
const integer = (n: number) => n.toLocaleString("en-US");
const seconds = (n: number | null) => (n === null ? "—" : `${(n / 1000).toFixed(2)} s`);
const usd = (n: number | null) => (n === null ? "—" : `${n < 0 ? "−" : ""}$${Math.abs(n).toFixed(4)}`);
const methods: Method[] = ["directMcp", "a2aMcp"];
function scoreLine(row: Group) {
  const { both, onlyA, onlyB, neither } = row.outcome;
  return `<tr><th>${row.label}</th>${methods
    .map((m) => {
      const n = row[m].matches;
      return `<td><span class="bar-score" style="--pct:${(100 * n) / row.pairs}%;--color:${m === "directMcp" ? "#6553e5" : "#008e82"}"><i></i>${n}/${row.pairs}</span></td>`;
    })
    .join("")}<td>${both}</td><td>${onlyA}</td><td>${onlyB}</td><td>${neither}</td></tr>`;
}
function table(title: string, headers: string[], rows: string, note: string) {
  return `<section class="block results"><h3 class="metric-title">${title}</h3><div class="scroll"><table>
    <thead><tr>${headers.map((t) => `<th>${t}</th>`).join("")}</tr></thead><tbody>${rows}</tbody>
    </table></div><p>${note}</p></section>`;
}
export function mediumMetrics(data: Snapshot, comparison: Comparison) {
  const { tasks, groups, all } = comparison;
  const outcomes = table(
    "Where did delegation help?",
    ["Task", "Direct", "Team", "Both", "Direct only", "Team only", "Neither"],
    tasks.map(scoreLine).join("") + groups.map(scoreLine).join("") + scoreLine(all),
    "The first four rows show separate tasks. The next two group them by the work required. Each question ran four times in fresh contexts, twice in each order.",
  );
  const resources = table(
    "Cost and time across all attempts",
    ["Method", "Model calls", "MCP", "A2A", "Tokens", "Median", "List USD", "With cache", "List USD / match"],
    methods
      .map((m) => {
        const s = all[m];
        return `<tr><th>${m === "directMcp" ? "Direct MCP" : "A2A + MCP"}</th><td>${s.modelCalls}</td><td>${s.mcpCalls}</td><td>${s.a2aCalls}</td><td>${integer(s.billedTokens)}</td><td>${seconds(s.medianMs)}</td><td>${usd(s.listUsd)}</td><td>${usd(s.cacheAdjustedUsd)}</td><td>${usd(s.usdPerMatch)}</td></tr>`;
      })
      .join(""),
    "List estimates price all inputs as uncached. The cache estimate uses the cached tokens reported by OpenAI. Failed attempts count toward total cost.",
  );
  const payoff = table(
    "Trade-offs for the team relative to Direct",
    ["Task", "Extra matches", "Median change", "Extra list USD", "USD / extra match"],
    [...tasks, ...groups, all]
      .map(
        (s) =>
          `<tr><th>${s.label}</th><td>${s.extraMatches}</td><td>${seconds(s.deltaMedianMs)}</td><td>${usd(s.deltaListUsd)}</td><td>${usd(s.incrementalUsdPerExtraMatch)}</td></tr>`,
      )
      .join(""),
    "Cost per extra match divides the change in uncached cost by the net increase in full matches. A dash means the team had no net gain in matches. This estimate excludes the value of waiting time.",
  );
  const rows = data.pairs.map((p, i) => {
    const task = data.scenarios.findIndex((s) => s.id === p.scenarioId);
    const round = 1 + data.pairs.slice(0, i).filter((q) => q.scenarioId === p.scenarioId).length;
    return `<tr><td><button data-select="${i}">${tasks[task].label} · ${round} ↗</button></td><td>${p.order}</td>${methods
      .map((m) => {
        const r = p.measurements[m];
        return `<td>${r.match ? "Match" : r.error ? "Error" : "Miss"}</td><td>${seconds(r.latencyMs)}</td><td>${r.modelCalls}</td><td>${integer((r.billedInputTokens ?? 0) + (r.billedOutputTokens ?? 0))}</td>`;
      })
      .join("")}</tr>`;
  });
  return (
    outcomes +
    resources +
    payoff +
    table(
      "Replay any pair in capture order",
      ["Task · run", "Order", "A · Direct", "Time", "Calls", "Tokens", "B · Team", "Time", "Calls", "Tokens"],
      rows.join(""),
      "Select a task and run to open the trace. Calls include every model request. A went first in AB pairs and B went first in BA pairs.",
    )
  );
}
