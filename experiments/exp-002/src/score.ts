import { answersEqual, matchesGroundTruth } from "../../exp-001/src/lib/engines/compare";
import { getGroundTruth, projectStructuredAnswer } from "../../exp-001/src/lib/scenarios/ground-truth";
import { DATASET } from "../../exp-001/src/lib/data/dataset";
import { object, type Obj, type ScenarioId } from "./contract";
import { isHard } from "./hard";
import references from "../hard/references.json";
import mediumReferences from "../medium/references.json";
import { isMedium } from "./medium";

// Log only the public field names that differed. Never persist a model answer.
export function mismatchedFields(id: ScenarioId, answer: Obj) {
  if (isHard(id) || isMedium(id)) {
    const expected: Obj = isMedium(id) ? mediumReferences[id] : references[id];
    const fields = Object.keys(expected).filter((key) => !answersEqual(expected[key], answer[key]));
    if (Object.keys(answer).some((k) => k !== "summary" && !Object.hasOwn(expected, k)))
      fields.push("unexpected_fields");
    return fields;
  }
  const reference = getGroundTruth(id) as Obj;
  const projected = projectStructuredAnswer(id, answer) as Obj;
  return Object.keys(reference).filter((key) => !answersEqual(reference[key], projected[key]));
}

export function score(id: ScenarioId, answer: Obj) {
  if (isHard(id) || isMedium(id))
    return {
      match: answersEqual(isMedium(id) ? mediumReferences[id] : references[id], answer),
      rankOrder: null,
      slackEvidence: null,
    };
  const match = matchesGroundTruth(id, answer);
  let rankOrder: boolean | null = null;
  let slackEvidence: boolean | null = null;
  if (id === "enterprise-health-scoring") {
    // The original reference is sorted by descending score, then descending MRR.
    const { ranked } = projectStructuredAnswer(id, answer) as { ranked: unknown[] | null };
    const expected = (getGroundTruth(id) as { ranked: unknown[] }).ranked;
    rankOrder =
      !!ranked && ranked.length === expected.length && expected.every((r, i) => answersEqual(r, ranked[i]));
  }
  if (id === "q4-churn-refund-audit") {
    const { accounts } = getGroundTruth(id) as { accounts: { name: string; atRisk: boolean }[] };
    const expected = accounts
      .filter((a) => a.atRisk)
      .flatMap((a) =>
        DATASET.slack
          .filter(
            (m) =>
              m.channel === "cs-escalations" &&
              m.thread_ts &&
              m.text.includes(a.name) &&
              /renewal|churn|cancel/i.test(m.text),
          )
          .map((m) => ({ name: a.name, channel: m.channel, thread_ts: m.thread_ts })),
      );
    const cited = Array.isArray(answer.accounts)
      ? answer.accounts
          .filter(object)
          .flatMap((a) =>
            Array.isArray(a.slackThreads)
              ? a.slackThreads.map((ref: unknown) =>
                  object(ref) ? { name: a.name, channel: ref.channel, thread_ts: ref.thread_ts } : null,
                )
              : [],
          )
      : [];
    // Slack timestamps are opaque strings, not approximate numbers.
    const keys = (rows: unknown[]) =>
      rows
        .map((row) => JSON.stringify(row))
        .sort()
        .join("\n");
    slackEvidence = expected.length > 0 && keys(expected) === keys(cited);
  }
  return { match, rankOrder, slackEvidence };
}
