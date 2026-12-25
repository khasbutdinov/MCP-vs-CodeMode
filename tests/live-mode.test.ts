import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildBenchmarkRequestBody, liveModeIgnoresClientScript } from "../src/lib/benchmark-request";
import { getDefaultScript } from "../src/lib/scenarios/scripts";
import type { StreamEvent } from "../src/lib/types";

const completeOpenAI = vi.fn();
const completeAnthropic = vi.fn();

vi.mock("../src/lib/llm/providers", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/lib/llm/providers")>();
  return {
    ...actual,
    completeOpenAI: (...args: unknown[]) => completeOpenAI(...args),
    completeAnthropic: (...args: unknown[]) => completeAnthropic(...args),
  };
});

function turn(partial: { text?: string; toolCalls?: Array<{ id: string; name: string; arguments: unknown }>; input?: number; output?: number }) {
  return {
    text: partial.text ?? "",
    toolCalls: partial.toolCalls ?? [],
    inputTokens: partial.input ?? 100,
    outputTokens: partial.output ?? 20,
    cachedInputTokens: 0,
    cacheWriteTokens: 0,
  };
}

describe("Live Mode request and repair path", () => {
  beforeEach(() => {
    completeOpenAI.mockReset();
    completeAnthropic.mockReset();
  });

  it("does not send the default editor script on a Live Mode benchmark request", () => {
    const body = buildBenchmarkRequestBody("q4-churn-refund-audit");
    expect(body).toEqual({ scenarioId: "q4-churn-refund-audit" });
    expect(body).not.toHaveProperty("script");
    expect(liveModeIgnoresClientScript(true, getDefaultScript("q4-churn-refund-audit"))).toBeUndefined();
    expect(liveModeIgnoresClientScript(false, getDefaultScript("q4-churn-refund-audit"))).toBe(
      getDefaultScript("q4-churn-refund-audit"),
    );
  });

  it("lets the live model write Code Mode and retries once after a sandbox error", async () => {
    const { runCodeModeLive } = await import("../src/lib/llm/live");
    const generated = `const refunds = await stripe.list_refunds({ created_gte: "2026-10-01T00:00:00.000Z", created_lte: "2026-12-31T23:59:59.999Z", limit: 100 });
return { refundedAccountCount: refunds.length, source: "live-model" };`;
    const repaired = `return { refundedAccountCount: 7, source: "repaired-live-model" };`;

    completeOpenAI
      .mockResolvedValueOnce(
        turn({
          toolCalls: [{ id: "d1", name: "discover_tools", arguments: { query: "stripe refunds" } }],
        }),
      )
      .mockResolvedValueOnce(turn({ text: "this is not valid javascript {{{" }))
      .mockResolvedValueOnce(turn({ text: repaired, input: 180, output: 40 }));

    const events: StreamEvent[] = [];
    const result = await runCodeModeLive(
      "q4-churn-refund-audit",
      "Which Q4 refunded accounts still have open high-priority Linear bugs?",
      { provider: "openai", apiKey: "sk-test-abcdefghijklmnopqrstuvwxyz" },
      (event) => events.push(event),
    );

    expect(completeOpenAI).toHaveBeenCalledTimes(3);
    expect(result.script).toBe(repaired);
    expect(result.script).not.toBe(getDefaultScript("q4-churn-refund-audit"));
    expect(result.metrics.roundTrips).toBe(3);
    expect(result.metrics.billedInputTokens).toBe(100 + 100 + 180);
    expect(events.some((event) => event.type === "sandbox_error")).toBe(true);
    expect(events.some((event) => event.type === "llm_round" && event.purpose.includes("Repair"))).toBe(true);
    expect(result.result).toEqual({ refundedAccountCount: 7, source: "repaired-live-model" });
    void generated;
  });

  it("ignores a client script override when the live runner is asked to generate", async () => {
    const { runBenchmark } = await import("../src/lib/engines/run");
    completeOpenAI.mockImplementation(async (options: { tools: unknown[] }) => {
      if (options.tools.length > 1) {
        return turn({ text: '{"summary":"classic"}' });
      }
      if (options.tools.length === 1) {
        return turn({
          toolCalls: [{ id: "d1", name: "discover_tools", arguments: { query: "stripe refunds" } }],
        });
      }
      return turn({ text: 'return { source: "generated-by-live-model" };' });
    });

    const events: StreamEvent[] = [];
    await runBenchmark({
      scenarioId: "q4-churn-refund-audit",
      emit: (event) => events.push(event),
      live: { provider: "openai", apiKey: "sk-test-abcdefghijklmnopqrstuvwxyz" },
      script: getDefaultScript("q4-churn-refund-audit"),
    });

    const complete = events.find((event) => event.type === "run_complete");
    expect(complete && complete.type === "run_complete" ? complete.script : "").toContain("generated-by-live-model");
    expect(complete && complete.type === "run_complete" ? complete.script : "").not.toBe(
      getDefaultScript("q4-churn-refund-audit"),
    );
  });
});
