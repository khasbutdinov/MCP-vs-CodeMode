import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { connect } from "../../exp-003/src/catalog";
import { run, type Run } from "../../exp-003/src/run";
import { grade, metricKeys } from "../../exp-003/src/v2/grading";
import { adapter, type RequestLog, type Send } from "./provider";
import {
  type Arm,
  allowance,
  arms,
  cost,
  dollars,
  full,
  guard,
  options,
  pilotPlan,
  plan,
  schedule,
} from "./policy";
import { withHistoryBounds } from "./history";

export type Attempt = Omit<Run, "proxy" | "usage" | "mode" | "trace" | "elapsedMs"> & {
  pair: number;
  round: number;
  arm: Arm;
  elapsedMs: number | null;
  trace: Array<
    Omit<Run["trace"][number], "usage" | "proxy" | "elapsedMs"> & {
      request: RequestLog;
      elapsedMs: number | null;
    }
  >;
};
export type Study = {
  kind: "live" | "control" | "fixture";
  revision: string;
  plan: typeof plan;
  startedAt: string;
  cacheKey: string;
  capNano: number | null;
  runs: Attempt[];
};
export type Capture = { send: Send; capNano: number; checkpoint: (data: Study) => void; fixture?: boolean };
const sum = <T>(xs: T[], value: (x: T) => number) => xs.reduce((n, x) => n + value(x), 0);
export function median(xs: number[]) {
  const sorted = xs.toSorted((a, b) => a - b);
  return (sorted[Math.floor((xs.length - 1) / 2)] + sorted[Math.floor(xs.length / 2)]) / 2;
}
const billOf = (t: Attempt["trace"][number]) => {
  if (!t.request.receipt) throw Error("Missing usage");
  return t.request.receipt;
};
const charge = (r: Attempt) => sum(r.trace, (t) => cost(billOf(t)));
const elapsed = (r: Attempt) => {
  if (r.elapsedMs === null) throw Error("Missing live duration");
  return r.elapsedMs;
};
function check(r: Attempt, live: boolean) {
  if (
    !r.trace.length ||
    !r.evaluation ||
    r.size !== plan.catalog ||
    r.trace.some((t) => t.request?.mode !== options[r.arm].mode)
  )
    throw Error("Invalid attempt");
  const verified = grade(
    r.id,
    r.answer ?? undefined,
    r.trace.flatMap((t) => t.actions),
  );
  if (
    !isDeepStrictEqual(verified, r.evaluation) ||
    verified.match !== r.match ||
    !isDeepStrictEqual(verified.differences, r.differences)
  )
    throw Error("Scores do not match saved evidence");
  if (!live) {
    if (
      r.error ||
      !r.match ||
      r.elapsedMs !== null ||
      r.trace.some((t) => t.request.receipt) ||
      metricKeys.some((k) => r.evaluation?.metrics[k] !== 1)
    )
      throw Error("Offline control failed");
    return;
  }
  let input = 0,
    output = 0;
  for (const t of r.trace) {
    const u = billOf(t);
    if (
      ![u.input, u.read, u.write, u.output].every((n) => Number.isSafeInteger(n) && n >= 0) ||
      u.input === 0 ||
      u.read + u.write > u.input ||
      u.output > plan.limits.perResponse
    )
      throw Error("Invalid token counts");
    if (r.arm === "off" && (u.read || u.write)) throw Error("Unexpected cache activity in Off");
    input += u.input;
    output += u.output;
  }
  if (input > plan.limits.input || output > plan.limits.output) throw Error("Token allowance exceeded");
  if (r.error && ["unexpected_model", "unexpected_tier", "output_overrun"].includes(r.error))
    throw Error(r.error);
}
function validatePair(a: Attempt, b: Attempt, live: boolean) {
  if (!a.trace[0].request.digest || a.trace[0].request.digest !== b.trace[0].request.digest)
    throw Error("Opening requests differ beyond cache mode");
  if (
    !live &&
    (!isDeepStrictEqual(
      a.trace.map((t) => t.request.digest),
      b.trace.map((t) => t.request.digest),
    ) ||
      !isDeepStrictEqual(a.answer, b.answer))
  )
    throw Error("Control paths diverged");
}
export async function sweep(revision: string, paid?: Capture) {
  const data: Study = {
    revision,
    kind: paid ? (paid.fixture ? "fixture" : "live") : "control",
    plan,
    runs: [],
    startedAt: new Date().toISOString(),
    cacheKey: paid ? `exp004-${randomUUID()}` : "exp004-control",
    capNano: paid?.capNano ?? null,
  };
  paid?.checkpoint(data);
  let spent = 0;
  let model: string | undefined;
  for (const spec of schedule) {
    if (paid && !allowance(spent, paid.capNano)) throw Error("Insufficient headroom for another pair");
    const gateway = withHistoryBounds(await connect(plan.catalog, true));
    try {
      for (const arm of spec.order) {
        const { log, provider } = adapter(arm, data.cacheKey, paid?.send);
        const {
          trace,
          elapsedMs,
          usage: _usage,
          proxy: _proxy,
          mode: _mode,
          ...fields
        } = await run(gateway, provider, "static", spec.id);
        const r: Attempt = {
          ...fields,
          pair: spec.pair,
          round: spec.round,
          arm,
          elapsedMs: paid ? elapsedMs : null,
          trace: trace.map(({ schemas, assistant, actions, elapsedMs }, i) => ({
            schemas,
            assistant,
            actions,
            elapsedMs: paid ? elapsedMs : null,
            request: log[i],
          })),
        };
        data.runs.push(r);
        paid?.checkpoint(data);
        if (data.kind === "live")
          console.log(
            `${data.runs.length}/${schedule.length * 2} · ${arm} · ${spec.id} · ${r.error ?? (r.match ? "pass" : "miss")}`,
          );
        check(r, !!paid);
        if (paid) {
          for (const t of r.trace) {
            model ??= t.request.model;
            if (!model || model !== t.request.model) throw Error("Provider changed model version");
            spent += guard(billOf(t));
          }
          if (spent > paid.capNano) throw Error("Budget overrun");
        }
      }
      validatePair(data.runs[data.runs.length - 2], data.runs[data.runs.length - 1], !!paid);
    } finally {
      await gateway.close();
    }
  }
  return data;
}

function counters(turns: Attempt["trace"]) {
  const u = turns.map(billOf);
  const input = sum(u, (t) => t.input),
    read = sum(u, (t) => t.read),
    write = sum(u, (t) => t.write);
  return {
    requests: u.length,
    input,
    ordinary: input - read - write,
    read,
    write,
    output: sum(u, (t) => t.output),
    readShare: input ? read / input : null,
    hitRequests: u.filter((t) => t.read > 0).length,
    hitRate: u.length ? u.filter((t) => t.read > 0).length / u.length : null,
    costNano: sum(u, cost),
    estimatedUsd: dollars(sum(u, cost)),
    sameTrafficUncachedUsd: dollars(sum(u, full)),
    guardNano: sum(u, guard),
  };
}
function describe(rows: Attempt[], live: boolean) {
  const turns = rows.flatMap((r) => r.trace);
  return {
    n: rows.length,
    correct: rows.filter((r) => r.match).length,
    answers: rows.filter((r) => r.answer).length,
    errors: rows.filter((r) => r.error).length,
    turns: turns.length,
    toolCalls: sum(turns, (t) => t.actions.length),
    toolErrors: sum(turns, (t) => t.actions.filter((a) => a.error).length),
    scores: Object.fromEntries(
      metricKeys.map((k) => [k, sum(rows, (r) => r.evaluation?.metrics[k] ?? 0) / rows.length]),
    ),
    observed: live
      ? {
          ...counters(turns),
          medianMs: median(rows.map(elapsed)),
          initial: counters(rows.map((r) => r.trace[0])),
          followup: counters(rows.flatMap((r) => r.trace.slice(1))),
          firstRound: counters(rows.filter((r) => r.round === 1).flatMap((r) => r.trace)),
          laterRounds: counters(rows.filter((r) => r.round > 1).flatMap((r) => r.trace)),
        }
      : null,
  };
}

export function summarize(data: Study) {
  const { runs } = data;
  const live = data.kind === "live" || data.kind === "fixture";
  if (
    (!isDeepStrictEqual(data.plan, plan) && !isDeepStrictEqual(data.plan, pilotPlan)) ||
    runs.length !== 2 * schedule.length ||
    (!live && data.kind !== "control")
  )
    throw Error("Incomplete or incompatible study");
  let reserved = 0,
    cheaper = 0,
    faster = 0,
    both = 0;
  const deltas: number[] = [];
  const snapshots = new Set<string>();
  for (const [i, spec] of schedule.entries()) {
    const pair = runs.slice(2 * i, 2 * i + 2);
    if (live && !allowance(reserved, data.capNano ?? 0)) throw Error("Invalid budget");
    pair.forEach((r, j) => {
      if (r.id !== spec.id || r.arm !== spec.order[j] || r.round !== spec.round || r.pair !== i + 1)
        throw Error("Wrong order");
      check(r, live);
      if (live)
        for (const t of r.trace) {
          reserved += guard(billOf(t));
          snapshots.add(t.request.model ?? "");
        }
    });
    validatePair(pair[0], pair[1], live);
    const [off, on] = pair[0].arm === "off" ? pair : pair.reverse();
    both += Number(off.match && on.match);
    if (live) {
      cheaper += Number(charge(on) < charge(off));
      faster += Number(elapsed(on) < elapsed(off));
      deltas.push(elapsed(on) - elapsed(off));
    }
  }
  if (live && (reserved > (data.capNano ?? 0) || snapshots.size !== 1 || snapshots.has("")))
    throw Error("Invalid capture");
  const [off, on] = arms.map((a) =>
    describe(
      runs.filter((r) => r.arm === a),
      live,
    ),
  );
  const a = off.observed,
    b = on.observed;
  const comparison =
    a && b
      ? {
          model: [...snapshots][0],
          guardUsd: dollars(reserved),
          totalUsd: dollars(a.costNano + b.costNano),
          savedUsd: dollars(a.costNano - b.costNano),
          savings: 1 - b.costNano / a.costNano,
          pairedMedianDeltaMs: median(deltas),
          cheaper,
          faster,
          bothCorrect: both,
          onCacheEffectUsd: dollars(
            sum(
              runs.filter((r) => r.arm === "on"),
              (r) => sum(r.trace, (t) => full(billOf(t)) - cost(billOf(t))),
            ),
          ),
          verdict: !b.read
            ? "no_observed_reuse"
            : !on.correct && !off.correct
              ? "no_correct_answers"
              : on.correct < off.correct
                ? "lower_accuracy"
                : b.costNano >= a.costNano
                  ? "no_cost_saving"
                  : "lower_cost_at_equal_or_higher_accuracy",
        }
      : null;
  const questions = plan.topics.map(({ id }) => {
    const [off, on] = arms.map((arm) =>
      describe(
        runs.filter((r) => r.id === id && r.arm === arm),
        live,
      ),
    );
    return { id, off, on };
  });
  return { pairs: schedule.length, off, on, comparison, questions };
}
export type Summary = ReturnType<typeof summarize>;
