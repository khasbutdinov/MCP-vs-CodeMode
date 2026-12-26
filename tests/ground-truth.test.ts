import { describe, expect, it } from "vitest";
import { DATASET_NOW } from "../src/lib/data/dataset";
import { runClassicBuiltin } from "../src/lib/engines/classic";
import { runCodeModeBuiltin } from "../src/lib/engines/codemode";
import { compareEngines, matchesGroundTruth } from "../src/lib/engines/compare";
import { getGroundTruth, projectStructuredAnswer } from "../src/lib/scenarios/ground-truth";
import { SCENARIOS } from "../src/lib/scenarios/catalog";
import type { EngineMetrics, ScenarioId } from "../src/lib/types";

function metrics(engine: EngineMetrics["engine"]): EngineMetrics {
  return {
    engine,
    roundTrips: engine === "classic" ? 6 : 2,
    toolCalls: engine === "classic" ? 12 : 4,
    tokens: { schemas: 100, intermediate: 50, output: 20, total: 170 },
    billedInputTokens: 1000,
    billedOutputTokens: 100,
    latencyMs: 800,
    modeledLlmMs: 700,
    measuredExecMs: 100,
    estimatedCostUsd: 0.01,
    estimatedCostUsdCached: 0.004,
    pricingModel: "gpt-5.4-mini",
    cachedInputTokens: 200,
    contextWindowTokens: 1200,
    contextFillPct: 4,
  };
}

describe("deterministic scenario ground truth", () => {
  it("uses the frozen dataset clock", () => {
    expect(DATASET_NOW).toBe("2026-12-25T23:59:59.999Z");
  });

  it("builds a stable structured answer for every scenario", () => {
    for (const scenario of SCENARIOS) {
      const first = getGroundTruth(scenario.id);
      const second = getGroundTruth(scenario.id);
      expect(first).toEqual(second);
      expect(matchesGroundTruth(scenario.id, first)).toBe(true);
    }
  });

  it("exposes the official structured fields for each scenario", () => {
    const q4 = getGroundTruth("q4-churn-refund-audit") as {
      refundedAccountCount: number;
      atRiskAccountCount: number;
      revenueAtRiskUsd: number;
      accounts: Array<{ name: string; arrUsd: number; atRisk: boolean; openHighBugCount: number }>;
    };
    expect(q4.refundedAccountCount).toBe(7);
    expect(q4.atRiskAccountCount).toBeGreaterThanOrEqual(4);
    expect(q4.revenueAtRiskUsd).toBeGreaterThan(10000);
    expect(q4.accounts).toHaveLength(7);
    expect(q4.accounts[0]).toEqual(
      expect.objectContaining({
        name: expect.any(String),
        arrUsd: expect.any(Number),
        atRisk: expect.any(Boolean),
        openHighBugCount: expect.any(Number),
      }),
    );

    const pr = getGroundTruth("pr-velocity-stale-triage") as {
      flagged: Array<{ number: number; title: string; linkedIssue: string | null }>;
      flaggedCount: number;
    };
    expect(pr.flaggedCount).toBe(pr.flagged.length);
    expect(pr.flaggedCount).toBeGreaterThan(0);

    const incident = getGroundTruth("incident-root-cause") as {
      spikeFingerprint: string;
      culpritDeployId: string;
      culpritSha: string;
      slackCorroborated: boolean;
    };
    expect(incident.spikeFingerprint).toBe("hmac_verification_failed");
    expect(incident.culpritDeployId).toBe("dep_1042");
    expect(incident.culpritSha).toBe("9f3c1a2");
    expect(incident.slackCorroborated).toBe(true);

    const health = getGroundTruth("enterprise-health-scoring") as {
      accountCount: number;
      ranked: Array<{ name: string; score: number }>;
    };
    expect(health.accountCount).toBeGreaterThanOrEqual(40);
    expect(health.ranked).toHaveLength(10);
    expect(health.ranked[0]?.score).toBeGreaterThanOrEqual(health.ranked[9]?.score ?? 0);
  });

  it("matches builtin Classic and Code Mode results against ground truth", async () => {
    for (const scenario of SCENARIOS) {
      const classic = await runClassicBuiltin(scenario.id, scenario.question, () => undefined);
      const code = await runCodeModeBuiltin(scenario.id, scenario.question, () => undefined);
      expect(matchesGroundTruth(scenario.id, classic.result), `${scenario.id} classic`).toBe(true);
      expect(matchesGroundTruth(scenario.id, code.result), `${scenario.id} code`).toBe(true);

      const comparison = compareEngines(classic.metrics, code.metrics, classic.result, code.result, scenario.id);
      expect(comparison.answersMatch).toBe(true);
      expect(comparison.classicMatchesGroundTruth).toBe(true);
      expect(comparison.codeModeMatchesGroundTruth).toBe(true);
    }
  });

  it("ignores free-text summary differences when scoring ground truth", () => {
    const truth = getGroundTruth("pr-velocity-stale-triage") as Record<string, unknown>;
    expect(
      matchesGroundTruth("pr-velocity-stale-triage", {
        ...truth,
        summary: "A completely different prose summary.",
      }),
    ).toBe(true);
  });

  it("projects builtin rich incident and health payloads onto the official fields", async () => {
    const incident = await runCodeModeBuiltin("incident-root-cause", "q", () => undefined);
    expect(projectStructuredAnswer("incident-root-cause", incident.result)).toEqual(
      getGroundTruth("incident-root-cause"),
    );

    const health = await runCodeModeBuiltin("enterprise-health-scoring", "q", () => undefined);
    expect(projectStructuredAnswer("enterprise-health-scoring", health.result)).toEqual(
      getGroundTruth("enterprise-health-scoring"),
    );
  });
});

describe("ground-truth comparison flags", () => {
  const scenarioId: ScenarioId = "pr-velocity-stale-triage";
  const truth = () => getGroundTruth(scenarioId) as { flagged: unknown[]; flaggedCount: number };
  const classic = metrics("classic");
  const codeMode = metrics("codemode");

  it("marks both engines as matching when both equal ground truth", () => {
    const answer = { ...truth(), summary: "classic prose" };
    const other = { ...truth(), summary: "code mode prose" };
    const comparison = compareEngines(classic, codeMode, answer, other, scenarioId);
    expect(comparison.answersMatch).toBe(true);
    expect(comparison.classicMatchesGroundTruth).toBe(true);
    expect(comparison.codeModeMatchesGroundTruth).toBe(true);
  });

  it("marks only Classic as matching when Code Mode misses ground truth", () => {
    const comparison = compareEngines(
      classic,
      codeMode,
      truth(),
      { flagged: [], flaggedCount: 0, summary: "miss" },
      scenarioId,
    );
    expect(comparison.answersMatch).toBe(false);
    expect(comparison.classicMatchesGroundTruth).toBe(true);
    expect(comparison.codeModeMatchesGroundTruth).toBe(false);
  });

  it("marks only Code Mode as matching when Classic misses ground truth", () => {
    const comparison = compareEngines(
      classic,
      codeMode,
      { flagged: [], flaggedCount: 0, summary: "miss" },
      truth(),
      scenarioId,
    );
    expect(comparison.answersMatch).toBe(false);
    expect(comparison.classicMatchesGroundTruth).toBe(false);
    expect(comparison.codeModeMatchesGroundTruth).toBe(true);
  });

  it("marks neither engine as matching when both miss ground truth", () => {
    const comparison = compareEngines(
      classic,
      codeMode,
      { flagged: [], flaggedCount: 0 },
      { flagged: [{ number: 1, title: "wrong", linkedIssue: null }], flaggedCount: 1 },
      scenarioId,
    );
    expect(comparison.answersMatch).toBe(false);
    expect(comparison.classicMatchesGroundTruth).toBe(false);
    expect(comparison.codeModeMatchesGroundTruth).toBe(false);
  });
});
