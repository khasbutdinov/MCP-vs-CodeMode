import { limits, model, type Provider, price, maxRunUsd } from "../../exp-002/src/contract";
import { connect, sizes, topK } from "./catalog";
import { type Mode, type Run, run, topics } from "./run";
import { metricKeys } from "./v2/grading";

export const plan = {
  study: "EXP-003",
  model,
  seed: 20261225,
  sizes,
  topics,
  limits,
  topK,
  criteria:
    "At least as many correct answers, fewer combined tokens and lower median elapsed time at this and every larger measured size in the full grid.",
};

export const schedule = topics.flatMap((_, block) =>
  sizes.map((_, index) => {
    const i = (index + block) % sizes.length;
    const j = (i + block) % topics.length;
    const order: Mode[] =
      (j + [0, 1, 1, 0, 0, 1][i]) % 2 === 0 ? ["static", "dynamic"] : ["dynamic", "static"];
    return { size: sizes[i], id: topics[j].id, order };
  }),
);

export type Study = {
  kind: "live" | "control";
  plan: typeof plan & { version?: "v2" };
  runs: Run[];
  startedAt: string;
  budgetUsd?: number;
  revision: string;
};
export const upperCost = (row: Run) => (row.usage ? price(row.usage.input, row.usage.output) : 0);
export const enoughBudget = (spent: number, cap: number) => spent + 2 * maxRunUsd <= cap + 1e-10;
export async function sweep(
  provider: Provider,
  revision: string,
  cap?: number,
  save?: (study: Study) => void,
  v2 = false,
) {
  const live = provider.mode === "live";
  if (live && (!cap || !Number.isFinite(cap) || cap <= 0 || !save)) throw Error("Missing capture settings");
  const study: Study = {
    kind: live ? "live" : "control",
    plan: v2 ? { ...plan, version: "v2" } : plan,
    runs: [],
    startedAt: new Date().toISOString(),
    revision,
    budgetUsd: cap,
  };
  save?.(study);
  let spent = 0;
  for (const { size, id, order } of schedule) {
    if (live && !enoughBudget(spent, cap ?? 0)) throw Error("Budget cannot cover another complete pair.");
    const gateway = await connect(size, v2);
    try {
      for (const mode of order) {
        const row = await run(gateway, provider, mode, id);
        study.runs.push(row);
        save?.(study);
        if (live) {
          if (!row.usage) throw Error("Usage unavailable. Stopping to preserve the budget.");
          spent += upperCost(row);
          console.log(
            `${study.runs.length}/${schedule.length * 2} · ${size} · ${id} · ${mode} · ${row.error ?? (row.match ? "match" : "miss")} · $${spent.toFixed(5)} uncached total`,
          );
          if (row.usage.input > limits.input || row.usage.output > limits.output)
            throw Error("Usage exceeded the per-run allowance.");
        }
      }
    } finally {
      await gateway.close();
    }
  }
  return study;
}

function median(values: number[]) {
  const a = values.toSorted((a, b) => a - b);
  return (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2;
}
export function meanScores(rows: Run[]) {
  return Object.fromEntries(
    metricKeys.map((k) => [k, rows.reduce((s, r) => s + (r.evaluation?.metrics[k] ?? 0), 0) / rows.length]),
  );
}
export function metrics(rows: Run[]) {
  const usage = rows.map((row) => row.usage ?? row.proxy);
  const input = usage.reduce((sum, val) => sum + (val?.input ?? 0), 0);
  const output = usage.reduce((sum, val) => sum + (val?.output ?? 0), 0);
  return {
    matches: rows.filter((r) => r.match).length,
    ...(rows.every((r) => r.evaluation)
      ? { scores: meanScores(rows), legacyMatches: rows.filter((r) => r.evaluation?.legacy).length }
      : {}),
    n: rows.length,
    input,
    output,
    tokens: input + output,
    ms: median(rows.map((r) => r.elapsedMs)),
    rounds: rows.reduce((n, r) => n + r.trace.length, 0),
    searches: rows
      .flatMap((r) => r.trace)
      .flatMap((t) => t.actions)
      .filter((a) => a.name === "discover_tools").length,
  };
}
export function summarize(data: Study) {
  const live = data.kind === "live";
  const expected = schedule.flatMap(({ id, size, order }) => order.map((mode) => ({ id, size, mode })));
  const complete =
    data.runs.length === expected.length &&
    expected.every(({ id, size, mode }, i) => {
      const r = data.runs[i];
      return (
        r.id === id &&
        r.size === size &&
        r.mode === mode &&
        (data.plan.version === "v2" ? !!r.evaluation && !(!r.answer && r.match) : !r.evaluation) &&
        (live ? !!r.usage && !r.proxy : !!r.proxy && !r.usage)
      );
    });
  if (!complete) throw Error("Incomplete, mixed or out-of-order grid. Inspect the attempt log.");
  const grid = sizes.map((size) => {
    const rows = data.runs.filter((r) => r.size === size);
    const left = metrics(rows.filter((r) => r.mode === "static"));
    const right = metrics(rows.filter((r) => r.mode === "dynamic"));
    const quality = right.matches >= left.matches;
    return {
      size,
      static: left,
      dynamic: right,
      quality,
      lowerTokens: right.tokens < left.tokens,
      faster: right.ms < left.ms,
    };
  });
  const first = (check: (cell: (typeof grid)[number]) => boolean) =>
    grid.find((_, i) => grid.slice(i).every(check))?.size ?? null;
  return {
    grid,
    thresholds: live
      ? {
          tokens: first((r) => r.quality && r.lowerTokens),
          time: first((r) => r.quality && r.faster),
          both: first((r) => r.quality && r.lowerTokens && r.faster),
        }
      : null,
    uncachedUsd: live ? data.runs.reduce((v, r) => v + upperCost(r), 0) : null,
  };
}
