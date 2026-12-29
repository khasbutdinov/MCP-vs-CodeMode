import { getGroundTruth } from "../../../exp-001/src/lib/scenarios/ground-truth";
import { matchesGroundTruth } from "../../../exp-001/src/lib/engines/compare";
import type { ScenarioId } from "../../../exp-001/src/lib/types";
import { mismatchedFields } from "../../../exp-002/src/score";
import { type Obj, object } from "../../../exp-002/src/contract";
import { fixture as d, health, pr, refund } from "./fixtures";
import { evidence, riskThreads } from "./evidence";

const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(object) : []);
const named = (rows: Obj[], name: unknown) => rows.find((r) => r.name === name);
const amount = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const scores = new Map(
  d.customers.map((c) => {
    const windows = d.metrics.filter((m) => m.account_slug === c.slug && m.metric === "api_requests");
    const before = windows.find((m) => m.window === "prior_30d")?.value;
    const after = windows.find((m) => m.window === "last_30d")?.value;
    const drop = before && after !== undefined ? Math.round(((before - after) * 100) / before) : 0;
    const late =
      c.status === "past_due" ||
      [...d.invoices, ...d.subscriptions].some((r) => r.customer === c.id && r.status === "past_due");
    const tickets = d.issues.filter(
      (i) => i.state !== "done" && i.state !== "canceled" && i.labels.includes(c.slug),
    );
    const value =
      (drop >= 30 ? 35 : drop >= 15 ? 20 : 0) +
      (late ? 25 : 0) +
      (tickets.some((i) => i.priority === 1) ? 20 : 0) +
      (tickets.some((i) => i.priority === 2) ? 12 : 0) +
      Math.min(12, 3 * tickets.length);
    return [c.name, value] as const;
  }),
);

export function grade(id: ScenarioId, answer: Obj | undefined, actions: Parameters<typeof evidence>[1]) {
  const a = answer ?? {},
    ref = getGroundTruth(id) as Obj;
  const legacy = !!answer && matchesGroundTruth(id, a);
  const differences = answer ? mismatchedFields(id, a) : ["no_answer"];
  const checks: Record<string, boolean> = {};
  const diagnostics: Obj = {};
  const fail = (field: string) => {
    if (!differences.includes(field)) differences.push(field);
  };
  if (id === refund) {
    const rows = list(a.accounts);
    for (const item of list(ref.accounts)) {
      const row = named(rows, item.name);
      for (const field of ["arrUsd", "openHighBugCount", "atRisk"])
        checks[`${item.name}.${field}`] = row?.[field] === item[field];
    }
    for (const key of ["refundedAccountCount", "atRiskAccountCount", "revenueAtRiskUsd"])
      checks[key] = a[key] === ref[key];
    const total = a.revenueAtRiskUsd;
    const sum =
      rows.length && rows.every((r) => typeof r.atRisk === "boolean" && amount(r.arrUsd))
        ? rows.reduce((s, r) => s + (r.atRisk ? Number(r.arrUsd) : 0), 0)
        : null;
    diagnostics.arr = {
      expected: ref.revenueAtRiskUsd,
      reported: total ?? null,
      sumOfReportedRows: sum,
      status:
        total === undefined
          ? "absent"
          : !amount(total)
            ? "invalid_number"
            : total === ref.revenueAtRiskUsd
              ? "correct"
              : "wrong",
      consistent: sum !== null && total === sum,
    };
    const refs = rows.flatMap((r) =>
      list(r.slackThreads).map((t) => JSON.stringify([r.name, t.channel, t.thread_ts])),
    );
    const wanted = riskThreads.map((t) => JSON.stringify([t.name, t.channel, t.thread_ts]));
    const valid = rows.every(
      (r) => r.slackThreads === undefined || (Array.isArray(r.slackThreads) && r.slackThreads.every(object)),
    );
    const citations = valid && JSON.stringify(refs.sort()) === JSON.stringify(wanted.sort());
    diagnostics.citations = citations;
    if (!citations) fail("slackThreads");
    if (!Object.values(checks).every(Boolean) && legacy) fail("field_types");
  } else if (id === health) {
    const rows = list(a.ranked),
      target = list(ref.ranked);
    checks.accountCount = a.accountCount === ref.accountCount;
    const seen = new Set<string>();
    const incorrect: Obj[] = [];
    for (let i = 0; i < target.length; i++) {
      const r = rows[i],
        name = typeof r?.name === "string" ? r.name : "";
      const expected = scores.get(name);
      const ok = expected !== undefined && !seen.has(name) && expected === r?.score;
      checks[`score.${i + 1}`] = ok;
      if (!ok)
        incorrect.push({ position: i + 1, name, expected: expected ?? null, reported: r?.score ?? null });
      seen.add(name);
    }
    const order = rows.length === target.length && target.every((r, i) => rows[i].name === r.name);
    diagnostics.rank = {
      orderedNames: order,
      missing: target.filter((r) => !named(rows, r.name)).map((r) => r.name),
      extra: rows
        .filter((r, i) => !named(target, r.name) || rows.findIndex((x) => x.name === r.name) !== i)
        .map((r) => r.name),
      incorrect,
    };
    if (!order) fail("rank_order");
    if (legacy && !Object.values(checks).every(Boolean)) fail("field_types");
  } else if (id === pr) {
    const rows = list(a.flagged);
    checks.flaggedCount = a.flaggedCount === ref.flaggedCount;
    for (const r of list(ref.flagged))
      checks[`PR.${r.number}`] = rows.some((p) => p.number === r.number && p.linkedIssue === r.linkedIssue);
    diagnostics.countConsistent = Array.isArray(a.flagged) && a.flaggedCount === a.flagged.length;
    if (legacy && !Object.values(checks).every(Boolean)) fail("field_types");
  } else {
    for (const key of Object.keys(ref)) checks[key] = a[key] === ref[key];
    if (legacy && !Object.values(checks).every(Boolean)) fail("field_types");
  }
  const coverage = evidence(id, actions);
  const computed = Object.values(checks).filter(Boolean).length;
  const match = legacy && differences.length === 0;
  return {
    match,
    legacy,
    differences,
    metrics: {
      toolSelection: coverage.selection,
      dataCompleteness: coverage.completeness,
      calculation: computed / Object.keys(checks).length,
      finalAnswer: Number(match),
    },
    groups: coverage.detail,
    offTask: coverage.extra,
    checks,
    diagnostics,
  };
}
export type Grade = ReturnType<typeof grade>;
export const metricKeys = ["toolSelection", "dataCompleteness", "calculation", "finalAnswer"] as const;
