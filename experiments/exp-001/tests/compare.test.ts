import { describe, expect, it } from "vitest";
import { answersEqual, canonicalAnswer, compareEngines } from "../src/lib/engines/compare";
import type { EngineMetrics } from "../src/lib/types";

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

describe("structural answer comparison", () => {
  it("treats objects with different key order as the same answer", () => {
    const classic = { scenario: "q4", atRiskAccountCount: 4, revenueAtRiskUsd: 12000 };
    const codeMode = { revenueAtRiskUsd: 12000, scenario: "q4", atRiskAccountCount: 4 };
    expect(answersEqual(classic, codeMode)).toBe(true);
    expect(canonicalAnswer(classic)).toBe(canonicalAnswer(codeMode));
  });

  it("treats nested objects with shuffled keys as equal", () => {
    const classic = {
      accounts: [{ name: "Northwind", refundTotalUsd: 40, atRisk: true }],
      summary: "ok",
    };
    const codeMode = {
      summary: "ok",
      accounts: [{ atRisk: true, refundTotalUsd: 40, name: "Northwind" }],
    };
    expect(answersEqual(classic, codeMode)).toBe(true);
  });

  it("accepts currency and rate drift within 1e-2", () => {
    expect(answersEqual({ refundTotalUsd: 19.994 }, { refundTotalUsd: 20.0 })).toBe(true);
    expect(answersEqual({ rate: 0.125 }, { rate: 0.13 })).toBe(true);
    expect(answersEqual(1, 1.0)).toBe(true);
    expect(answersEqual("12.50", 12.5)).toBe(true);
    expect(answersEqual("12.50", "12.5")).toBe(true);
  });

  it("requires exact equality for integers and totals", () => {
    expect(answersEqual({ refundedAccountCount: 7 }, { refundedAccountCount: 8 })).toBe(false);
    expect(answersEqual({ revenueAtRiskUsd: 12000 }, { revenueAtRiskUsd: 12001 })).toBe(false);
    expect(answersEqual(7, 7.0)).toBe(true);
  });

  it("fails when float drift exceeds the currency tolerance", () => {
    expect(answersEqual({ refundTotalUsd: 19.98 }, { refundTotalUsd: 20.0 })).toBe(false);
    expect(answersEqual({ rate: 0.12 }, { rate: 0.14 })).toBe(false);
  });

  it("normalizes incidental string whitespace", () => {
    expect(answersEqual("  Northwind Logistics  ", "Northwind Logistics")).toBe(true);
    expect(answersEqual("open   high-priority  bugs", "open high-priority bugs")).toBe(true);
    expect(
      answersEqual(
        { summary: "  4 of 7 Q4 refunded accounts still have open high-priority bugs. " },
        { summary: "4 of 7 Q4 refunded accounts still have open high-priority bugs." },
      ),
    ).toBe(true);
  });

  it("matches unordered lists with the same items in a different order", () => {
    const classic = {
      flagged: [
        { number: 12, title: "Fix webhook retries" },
        { number: 18, title: "Repair checkout contract" },
      ],
    };
    const codeMode = {
      flagged: [
        { title: "Repair checkout contract", number: 18 },
        { title: "Fix webhook retries", number: 12 },
      ],
    };
    expect(answersEqual(classic, codeMode)).toBe(true);
    expect(answersEqual(["LIN-441", "LIN-502"], ["LIN-502", "LIN-441"])).toBe(true);
  });

  it("fails on missing items, extra items, or wrong list values", () => {
    expect(answersEqual(["LIN-441", "LIN-502"], ["LIN-441"])).toBe(false);
    expect(answersEqual(["LIN-441"], ["LIN-441", "LIN-502"])).toBe(false);
    expect(answersEqual(["LIN-441", "LIN-502"], ["LIN-441", "LIN-388"])).toBe(false);
    expect(
      answersEqual(
        { accounts: [{ name: "Northwind", refundTotalUsd: 40 }] },
        { accounts: [{ name: "Northwind", refundTotalUsd: 55 }] },
      ),
    ).toBe(false);
  });

  it("fails on real semantic mismatches", () => {
    expect(answersEqual({ atRisk: true }, { atRisk: false })).toBe(false);
    expect(answersEqual({ name: "Northwind" }, { name: "Helios" })).toBe(false);
    expect(answersEqual({ extra: 1, name: "Northwind" }, { name: "Northwind" })).toBe(false);
  });

  it("ignores top-level prose summary differences while still comparing structured fields", () => {
    expect(
      answersEqual(
        {
          flagged: [{ number: 12, title: "Fix webhook retries", linkedIssue: "LIN-441" }],
          flaggedCount: 3,
          summary: "3 open PRs are failing CI and still linked to stale Linear issues.",
        },
        {
          flagged: [{ number: 12, title: "Fix webhook retries", linkedIssue: "LIN-441" }],
          flaggedCount: 3,
          summary: "Found three pull requests that fail CI and remain attached to stale issues.",
        },
      ),
    ).toBe(true);

    expect(
      answersEqual(
        { flaggedCount: 3, summary: "same structured data, different prose A" },
        { flaggedCount: 2, summary: "same structured data, different prose A" },
      ),
    ).toBe(false);

    expect(
      answersEqual(
        { accounts: [{ name: "Northwind", arrUsd: 12000 }], summary: "alpha" },
        { accounts: [{ name: "Northwind", arrUsd: 9000 }], summary: "alpha" },
      ),
    ).toBe(false);

    expect(
      answersEqual(
        { nested: { summary: "keep nested prose" }, summary: "ignore me" },
        { nested: { summary: "different nested prose" }, summary: "or me" },
      ),
    ).toBe(false);
  });

  it("marks compareEngines answersMatch from the structural comparison", () => {
    const classic = metrics("classic");
    const codeMode = metrics("codemode");
    const matched = compareEngines(
      classic,
      codeMode,
      { revenueAtRiskUsd: 12000.004, accounts: [{ name: "Helios" }, { name: "Northwind" }] },
      { accounts: [{ name: "Northwind" }, { name: "Helios" }], revenueAtRiskUsd: 12000 },
    );
    expect(matched.answersMatch).toBe(true);
    expect(matched.classicMatchesGroundTruth).toBe(false);
    expect(matched.codeModeMatchesGroundTruth).toBe(false);

    const mismatched = compareEngines(
      classic,
      codeMode,
      { revenueAtRiskUsd: 12000, atRiskAccountCount: 4 },
      { revenueAtRiskUsd: 9000, atRiskAccountCount: 4 },
    );
    expect(mismatched.answersMatch).toBe(false);
  });
});
