import { Failure, limits, object } from "../../exp-002/src/contract";
import { topics } from "../../exp-003/src/run";

export const arms = ["off", "on"] as const;
export type Arm = (typeof arms)[number];
// All prices are integer nanodollars per token, including the entire write price.
export const rates = { ordinary: 100, read: 10, write: 125, output: 500 };
export const options = {
  off: { mode: "explicit", ttl: "30m" },
  on: { mode: "implicit", ttl: "30m" },
} as const;
export const pilotPlan = {
  study: "EXP-004",
  model: "gpt-6-luna",
  endpoint: "https://api.openai.com/v1/responses",
  version: "v1",
  seed: 20261225,
  catalog: 32,
  fixture: "EXP-003 V2",
  topics,
  limits,
  rates,
  options,
  rounds: 6,
  primary: "Total cost over all scheduled attempts, conditional on accuracy parity and valid cache counters.",
};
export const plan = {
  ...pilotPlan,
  version: "v2",
  fixture: "EXP-003 V2 with normalized Slack history bounds",
};
// Rotate question order and balance who starts by question and by round.
export const schedule = Array.from({ length: plan.rounds }, (_, i) =>
  topics.map((_, j) => {
    const k = ([0, 1, 2, 3, 0, 2][i] + j) % topics.length;
    return {
      pair: i * topics.length + j + 1,
      round: i + 1,
      id: topics[k].id,
      order: (k + [0, 1, 1, 0, 0, 1][i]) % 2 ? [...arms].reverse() : [...arms],
    };
  }),
).flat();

export type Receipt = { input: number; read: number; write: number; output: number };
const count = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
export function receipt(value: unknown): Receipt {
  if (!object(value) || !object(value.input_tokens_details)) throw new Failure("missing_usage");
  const { input_tokens: input, output_tokens: output, input_tokens_details: d } = value;
  const { cached_tokens: read, cache_write_tokens: write, cache_write_tokens_details: ttl } = d;
  if (
    !count(input) ||
    !input ||
    !count(read) ||
    !count(write) ||
    !count(output) ||
    read + write > input ||
    (value.total_tokens !== undefined && value.total_tokens !== input + output)
  )
    throw new Failure("invalid_usage");
  if (ttl !== undefined && (!object(ttl) || ttl.ttl_12h_tokens !== 0 || ttl.ttl_30m_tokens !== write))
    throw new Failure("unexpected_write_lifetime");
  return { input, read, write, output };
}
export const ordinary = (r: Receipt) => r.input - r.read - r.write;
export const cost = (r: Receipt) =>
  ordinary(r) * rates.ordinary + r.read * rates.read + r.write * rates.write + r.output * rates.output;
export const full = (r: Receipt) => r.input * rates.ordinary + r.output * rates.output;
export const guard = (r: Pick<Receipt, "input" | "output">) =>
  r.input * rates.write + r.output * rates.output;
export const pairReserve = 2 * guard(limits);
export const dollars = (nano: number) => nano / 1e9;
export function allowance(spent: number, cap: number) {
  return Number.isSafeInteger(spent) && spent >= 0 && Number.isSafeInteger(cap) && spent + pairReserve <= cap;
}
