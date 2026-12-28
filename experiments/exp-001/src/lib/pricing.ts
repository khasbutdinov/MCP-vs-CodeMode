export type PricingModelId = "gpt-5.4-mini" | "claude-haiku-4-5";

export type ModelPrice = {
  id: PricingModelId;
  label: string;
  provider: "openai" | "anthropic";
  inputPerMillion: number;
  cachedInputPerMillion: number;
  cacheWritePerMillion: number;
  outputPerMillion: number;
  cacheMinPrefixTokens: number;
};

/** Built-in simulation is priced with the same OpenAI list as live OpenAI BYOK. */
export const BUILTIN_PRICING_MODEL: PricingModelId = "gpt-5.4-mini";

export const OPENAI_LIVE_MODEL: PricingModelId = "gpt-5.4-mini";
export const ANTHROPIC_LIVE_MODEL: PricingModelId = "claude-haiku-4-5";

/**
 * Standard list prices checked 2026-12-25:
 * - gpt-5.4-mini: OpenAI API pricing ($0.75 / $0.075 cached / $4.50)
 * - claude-haiku-4-5: Anthropic pricing ($1 / $1.25 5m cache write / $0.10 cache hit / $5)
 */
export const MODEL_PRICES: Record<PricingModelId, ModelPrice> = {
  "gpt-5.4-mini": {
    id: "gpt-5.4-mini",
    label: "GPT-5.4 mini",
    provider: "openai",
    inputPerMillion: 0.75,
    cachedInputPerMillion: 0.075,
    cacheWritePerMillion: 0.75,
    outputPerMillion: 4.5,
    cacheMinPrefixTokens: 1024,
  },
  "claude-haiku-4-5": {
    id: "claude-haiku-4-5",
    label: "Claude Haiku 4.5",
    provider: "anthropic",
    inputPerMillion: 1,
    cachedInputPerMillion: 0.1,
    cacheWritePerMillion: 1.25,
    outputPerMillion: 5,
    cacheMinPrefixTokens: 1,
  },
};

export type BilledRound = {
  inputTokens: number;
  outputTokens: number;
  cacheablePrefixTokens: number;
  cachedInputTokens?: number;
  cacheWriteTokens?: number;
};

export function pricingModelForProvider(provider: "openai" | "anthropic"): PricingModelId {
  return provider === "anthropic" ? ANTHROPIC_LIVE_MODEL : OPENAI_LIVE_MODEL;
}

export function getModelPrice(model: PricingModelId): ModelPrice {
  return MODEL_PRICES[model];
}

function usd(tokens: number, perMillion: number): number {
  return (tokens / 1_000_000) * perMillion;
}

export function estimateUncachedCostUsd(rounds: BilledRound[], model: PricingModelId): number {
  const price = getModelPrice(model);
  return rounds.reduce(
    (sum, round) => sum + usd(round.inputTokens, price.inputPerMillion) + usd(round.outputTokens, price.outputPerMillion),
    0,
  );
}

export function estimateCachedCostUsd(rounds: BilledRound[], model: PricingModelId): number {
  const price = getModelPrice(model);
  let cost = 0;
  let prefixCached = false;

  for (const round of rounds) {
    const reportedCached = round.cachedInputTokens;
    const reportedWrite = round.cacheWriteTokens;
    if (reportedCached !== undefined || reportedWrite !== undefined) {
      const cached = Math.max(0, reportedCached ?? 0);
      const written = Math.max(0, reportedWrite ?? 0);
      const uncached = Math.max(0, round.inputTokens - cached - written);
      cost += usd(cached, price.cachedInputPerMillion);
      cost += usd(written, price.cacheWritePerMillion);
      cost += usd(uncached, price.inputPerMillion);
      cost += usd(round.outputTokens, price.outputPerMillion);
      prefixCached = prefixCached || cached > 0 || written > 0;
      continue;
    }

    const prefix = Math.min(round.cacheablePrefixTokens, round.inputTokens);
    const canCache = prefix >= price.cacheMinPrefixTokens;
    if (!canCache) {
      cost += usd(round.inputTokens, price.inputPerMillion) + usd(round.outputTokens, price.outputPerMillion);
      continue;
    }

    const suffix = round.inputTokens - prefix;
    if (!prefixCached) {
      cost += usd(prefix, price.cacheWritePerMillion);
      prefixCached = true;
    } else {
      cost += usd(prefix, price.cachedInputPerMillion);
    }
    cost += usd(suffix, price.inputPerMillion);
    cost += usd(round.outputTokens, price.outputPerMillion);
  }

  return cost;
}

export function modeledCachedInputTokens(rounds: BilledRound[], model: PricingModelId): number {
  const price = getModelPrice(model);
  let cached = 0;
  let prefixCached = false;
  for (const round of rounds) {
    if (round.cachedInputTokens !== undefined) {
      cached += round.cachedInputTokens;
      prefixCached = prefixCached || round.cachedInputTokens > 0;
      continue;
    }
    const prefix = Math.min(round.cacheablePrefixTokens, round.inputTokens);
    if (prefix < price.cacheMinPrefixTokens) continue;
    if (prefixCached) cached += prefix;
    else prefixCached = true;
  }
  return cached;
}

export function formatUsd(amount: number): string {
  if (amount === 0) return "$0.00";
  if (Math.abs(amount) < 0.01) return `$${amount.toFixed(4)}`;
  if (Math.abs(amount) < 1) return `$${amount.toFixed(3)}`;
  return `$${amount.toFixed(2)}`;
}
