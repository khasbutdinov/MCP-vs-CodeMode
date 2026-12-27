import { describe, expect, it } from "vitest";
import {
  estimateCachedCostUsd,
  estimateUncachedCostUsd,
  MODEL_PRICES,
  type BilledRound,
} from "../src/lib/pricing";
import { estimateCostUsd } from "../src/lib/tokens";

const rounds: BilledRound[] = [
  { inputTokens: 4000, outputTokens: 40, cacheablePrefixTokens: 3000 },
  { inputTokens: 7000, outputTokens: 50, cacheablePrefixTokens: 3000 },
  { inputTokens: 9000, outputTokens: 80, cacheablePrefixTokens: 3000 },
];

describe("cached vs uncached cost math", () => {
  it("prices gpt-5.4-mini with the published list rates", () => {
    expect(MODEL_PRICES["gpt-5.4-mini"].inputPerMillion).toBe(0.75);
    expect(MODEL_PRICES["gpt-5.4-mini"].cachedInputPerMillion).toBe(0.075);
    expect(MODEL_PRICES["gpt-5.4-mini"].outputPerMillion).toBe(4.5);
    const uncached = estimateCostUsd(1_000_000, 1_000_000, "gpt-5.4-mini");
    expect(uncached).toBeCloseTo(0.75 + 4.5, 10);
  });

  it("makes cached Classic-style rounds cheaper than uncached rounds", () => {
    const uncached = estimateUncachedCostUsd(rounds, "gpt-5.4-mini");
    const cached = estimateCachedCostUsd(rounds, "gpt-5.4-mini");
    expect(cached).toBeLessThan(uncached);
    const expectedCached =
      (4000 / 1_000_000) * 0.75 +
      (40 / 1_000_000) * 4.5 +
      (3000 / 1_000_000) * 0.075 +
      (4000 / 1_000_000) * 0.75 +
      (50 / 1_000_000) * 4.5 +
      (3000 / 1_000_000) * 0.075 +
      (6000 / 1_000_000) * 0.75 +
      (80 / 1_000_000) * 4.5;
    expect(cached).toBeCloseTo(expectedCached, 12);
  });

  it("uses Anthropic cache-write pricing on the first Haiku round", () => {
    const cached = estimateCachedCostUsd(rounds.slice(0, 2), "claude-haiku-4-5");
    const firstWrite = (3000 / 1_000_000) * 1.25 + (1000 / 1_000_000) * 1 + (40 / 1_000_000) * 5;
    const secondRead = (3000 / 1_000_000) * 0.1 + (4000 / 1_000_000) * 1 + (50 / 1_000_000) * 5;
    expect(cached).toBeCloseTo(firstWrite + secondRead, 12);
  });

  it("uses reported live cached tokens when the provider returns them", () => {
    const liveRounds: BilledRound[] = [
      { inputTokens: 5000, outputTokens: 20, cacheablePrefixTokens: 3000, cachedInputTokens: 0, cacheWriteTokens: 0 },
      { inputTokens: 8000, outputTokens: 30, cacheablePrefixTokens: 3000, cachedInputTokens: 3000, cacheWriteTokens: 0 },
    ];
    const cached = estimateCachedCostUsd(liveRounds, "gpt-5.4-mini");
    const expected =
      (5000 / 1_000_000) * 0.75 +
      (20 / 1_000_000) * 4.5 +
      (3000 / 1_000_000) * 0.075 +
      (5000 / 1_000_000) * 0.75 +
      (30 / 1_000_000) * 4.5;
    expect(cached).toBeCloseTo(expected, 12);
  });
});
