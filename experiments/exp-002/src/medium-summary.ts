import type { Method } from "./contract";
import { MEDIUM } from "./medium";
import { checkSchedule, report } from "./report";
import type { Pair } from "./run";

// Post-capture only. The capture guard always prices input at the uncached rate.
function accounting(pairs: Pair[], method: Method) {
  const rows = pairs.map((p) => p.measurements[method]);
  const spans = rows.flatMap((m) => m.trace.filter((s) => s.kind === "model"));
  const cached = spans.every((s) => s.usage?.cached !== undefined)
    ? spans.reduce((n, s) => n + (s.usage?.cached ?? 0), 0)
    : null;
  const stats = report(pairs, "medium")[method];
  if (stats.listUsd === null || stats.medianMs === null) throw Error("Incomplete measurements");
  return {
    ...stats,
    listUsd: stats.listUsd,
    medianMs: stats.medianMs,
    billedTokens: (stats.billedInputTokens ?? 0) + (stats.billedOutputTokens ?? 0),
    cachedInput: cached,
    cacheAdjustedUsd: cached === null ? null : stats.listUsd - (cached * 0.675) / 1e6,
    usdPerMatch: stats.matches ? stats.listUsd / stats.matches : null,
    answers: rows.filter((m) => m.trace.some((s) => s.kind === "model" && s.name === "answer")).length,
    fullCoverage: rows.filter((m) => !m.missingSystems.length).length,
    coveredMatches: rows.filter((m) => m.match && !m.missingSystems.length).length,
    coordinatorCalls: spans.filter((s) => s.actor === "coordinator").length,
    actionLimits: rows.filter((m) => m.mcpCalls + m.a2aCalls === 64).length,
    modelLimits: rows.filter((m) => m.modelCalls === 40).length,
  };
}
function summarizeGroup(label: string, pairs: Pair[]) {
  const a = accounting(pairs, "directMcp"),
    b = accounting(pairs, "a2aMcp");
  const { outcome } = report(pairs, "medium");
  const gain = outcome.onlyB - outcome.onlyA;
  const costDelta = b.listUsd - a.listUsd;
  const timeDelta = b.medianMs - a.medianMs;
  const efficiencyGain =
    gain === 0 && b.matches > 0 && costDelta <= 0 && timeDelta <= 0 && (costDelta < 0 || timeDelta < 0);
  return {
    label,
    pairs: pairs.length,
    outcome,
    directMcp: a,
    a2aMcp: b,
    extraMatches: gain,
    deltaListUsd: costDelta,
    deltaMedianMs: timeDelta,
    incrementalUsdPerExtraMatch: gain > 0 ? costDelta / gain : null,
    efficiencyGain,
  };
}
export function mediumSummary(pairs: Pair[]) {
  checkSchedule(pairs, "medium");
  const subset = (label: string, indices: number[]) =>
    summarizeGroup(
      label,
      pairs.filter((p) => indices.some((i) => p.scenarioId === MEDIUM[i].id)),
    );
  return {
    all: summarizeGroup("All tasks", pairs),
    groups: [subset("Independent lists", [0, 2]), subset("Joined decisions", [1, 3])],
    tasks: MEDIUM.map((t, i) => subset(t.label, [i])),
  };
}
