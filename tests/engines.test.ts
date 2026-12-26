import { describe, expect, it } from "vitest";
import { runClassicBuiltin } from "../src/lib/engines/classic";
import { runCodeModeBuiltin } from "../src/lib/engines/codemode";
import { answersEqual, compareEngines } from "../src/lib/engines/compare";
import { SCENARIOS } from "../src/lib/scenarios/catalog";
import type { StreamEvent } from "../src/lib/types";

describe("execution pipelines", () => {
  for (const scenario of SCENARIOS) {
    it(`runs both engines for ${scenario.id} and returns the same verified answer`, async () => {
      const classicEvents: string[] = [];
      const codeEvents: string[] = [];
      const classic = await runClassicBuiltin(scenario.id, scenario.question, (e) => classicEvents.push(e.type));
      const code = await runCodeModeBuiltin(scenario.id, scenario.question, (e) => codeEvents.push(e.type));

      expect(classic.metrics.roundTrips).toBeGreaterThan(code.metrics.roundTrips);
      expect(classic.metrics.tokens.schemas).toBeGreaterThan(code.metrics.tokens.schemas);
      expect(classic.metrics.toolCalls).toBeGreaterThan(4);
      expect(code.metrics.roundTrips).toBe(2);
      expect(answersEqual(classic.result, code.result)).toBe(true);

      const comparison = compareEngines(classic.metrics, code.metrics, classic.result, code.result, scenario.id);
      expect(comparison.answersMatch).toBe(true);
      expect(comparison.classicMatchesGroundTruth).toBe(true);
      expect(comparison.codeModeMatchesGroundTruth).toBe(true);
      expect(comparison.tokensSavedPct).toBeGreaterThan(20);
      expect(comparison.classicCostPerThousandUsdCached).toBeLessThan(comparison.classicCostPerThousandUsd);
      expect(comparison.codeModeCostPerThousandUsd).toBeGreaterThan(0);
      expect(classic.metrics.estimatedCostUsdCached).toBeLessThan(classic.metrics.estimatedCostUsd);
      expect(classicEvents).toContain("schemas_loaded");
      expect(codeEvents).toContain("discover");
      expect(codeEvents).toContain("sandbox_done");
    });
  }

  it("batches independent Classic MCP tool calls in the same round", async () => {
    const events: StreamEvent[] = [];
    const classic = await runClassicBuiltin("q4-churn-refund-audit", "q", (event) => events.push(event));
    const firstRoundCalls = events.filter((event) => event.type === "tool_call" && event.round === 1);
    expect(firstRoundCalls.length).toBeGreaterThan(1);
    expect(classic.metrics.toolCalls).toBeGreaterThan(classic.metrics.roundTrips);
    const sequentialWouldNeed = classic.metrics.toolCalls + 1;
    expect(classic.metrics.roundTrips).toBeLessThan(sequentialWouldNeed);
  });

  it("does not issue a discarded Linear list call in the PR triage scenario", async () => {
    const events: StreamEvent[] = [];
    await runClassicBuiltin("pr-velocity-stale-triage", "q", (event) => events.push(event));
    const issueListCalls = events.filter(
      (event): event is Extract<StreamEvent, { type: "tool_call" }> =>
        event.type === "tool_call" && event.name === "linear.list_issues",
    );
    expect(issueListCalls).toHaveLength(1);
    expect(issueListCalls[0]?.args).toEqual({ state: "open", limit: 200 });
  });

  it("produces scenario-specific facts from real tool results", async () => {
    const q4 = await runCodeModeBuiltin("q4-churn-refund-audit", "q", () => undefined);
    const q4Result = q4.result as { refundedAccountCount: number; atRiskAccountCount: number; revenueAtRiskUsd: number };
    expect(q4Result.refundedAccountCount).toBe(7);
    expect(q4Result.atRiskAccountCount).toBeGreaterThanOrEqual(4);
    expect(q4Result.revenueAtRiskUsd).toBeGreaterThan(10000);

    const incident = await runCodeModeBuiltin("incident-root-cause", "q", () => undefined);
    const incidentResult = incident.result as { culpritCommit: { sha: string }; culpritDeploy: { id: string } };
    expect(incidentResult.culpritCommit.sha).toBe("9f3c1a2");
    expect(incidentResult.culpritDeploy.id).toBe("dep_1042");

    const health = await runCodeModeBuiltin("enterprise-health-scoring", "q", () => undefined);
    const healthResult = health.result as { accountCount: number; ranked: unknown[] };
    expect(healthResult.accountCount).toBeGreaterThanOrEqual(40);
    expect(healthResult.ranked).toHaveLength(10);
  });
});
