import { beforeEach, describe, expect, it, vi } from "vitest";
import { benchmarkRejectsClientScript, buildBenchmarkRequestBody } from "../src/lib/benchmark-request";
import { DATASET_NOW, STALE_BEFORE } from "../src/lib/data/dataset";
import { classicLiveSystemPrompt, codeModeWriteSystemPrompt } from "../src/lib/scenarios/guidance";
import { getDefaultScript } from "../src/lib/scenarios/scripts";
import { discoverTools, formatDiscoveredSdk } from "../src/lib/tools/discover";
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
    expect(benchmarkRejectsClientScript(getDefaultScript("q4-churn-refund-audit"))).toBe(true);
    expect(benchmarkRejectsClientScript(undefined)).toBe(false);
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

  it("gives Classic MCP and Code Mode the same frozen dataset clock and concise output rules", () => {
    const classic = classicLiveSystemPrompt("pr-velocity-stale-triage");
    const stubs = formatDiscoveredSdk(discoverTools("github open pull requests check runs failing CI linear stale issues"));
    const code = codeModeWriteSystemPrompt("pr-velocity-stale-triage", stubs);

    for (const prompt of [classic, code]) {
      expect(prompt).toContain(DATASET_NOW);
      expect(prompt).toContain(STALE_BEFORE);
      expect(prompt).toContain("Do not use Date.now()");
      expect(prompt).toContain("flagged");
      expect(prompt).toContain("flaggedCount is flagged.length");
      expect(prompt).not.toContain("1842");
      expect(prompt).not.toContain("LIN-120");
    }
    expect(code).toContain("already runs inside an async function body");
    expect(code).toContain("ALWAYS return executable JavaScript");
    expect(code).toContain("Never return raw JSON");
    expect(code).toContain("return <finalAnswer>;");
    expect(code).toContain("Do not wrap the script in an async IIFE");
    expect(code).toContain("await github.list_pull_requests(args)");
    expect(code).toContain("Promise<GithubPullRequest[]>");
    expect(code).toContain("updatedAt");
    expect(code).toContain("linked_issue");
    expect(code).toContain("exactly these top-level keys");
    expect(code).not.toContain("Promise<unknown>");
    expect(code).not.toMatch(/declare function\s+github_/);
  });

  it("sends namespace stubs and the shared live guidance on the Code Mode write turn", async () => {
    const { runCodeModeLive } = await import("../src/lib/llm/live");
    completeOpenAI
      .mockResolvedValueOnce(
        turn({
          toolCalls: [
            {
              id: "d1",
              name: "discover_tools",
              arguments: { query: "telemetry error spike github deployments commits slack incident thread" },
            },
          ],
        }),
      )
      .mockResolvedValueOnce(turn({ text: 'return { source: "guided-live-model" };' }));

    await runCodeModeLive(
      "incident-root-cause",
      "Match the December 18 error spike to the production deployment and identify the culprit commit, with Slack corroboration.",
      { provider: "openai", apiKey: "sk-test-abcdefghijklmnopqrstuvwxyz" },
      () => undefined,
    );

    const writeCall = completeOpenAI.mock.calls[1]?.[0] as { messages: Array<{ content: string }> };
    const system = writeCall.messages[0]?.content ?? "";
    expect(system).toContain(DATASET_NOW);
    expect(system).toContain("await github.list_deployments(args)");
    expect(system).toContain("Promise<GithubDeployment[]>");
    expect(system).toContain("created_at");
    expect(system).not.toContain("Promise<unknown>");
    expect(system).not.toMatch(/declare function\s+github_list_deployments/);
    expect(system).toContain("already runs inside an async function body");
    expect(system).toContain("exact JSON field names");
    expect(system).toContain("ALWAYS return executable JavaScript");
    expect(system).toContain("await telemetry.query_errors(args)");
  });

  it("gives Classic MCP and Code Mode the same unambiguous scoring and revenue rules", () => {
    const healthClassic = classicLiveSystemPrompt("enterprise-health-scoring");
    const healthCode = codeModeWriteSystemPrompt(
      "enterprise-health-scoring",
      formatDiscoveredSdk(discoverTools("stripe billing customers invoices subscriptions linear issues telemetry usage metrics account health")),
    );
    const q4Classic = classicLiveSystemPrompt("q4-churn-refund-audit");
    const q4Code = codeModeWriteSystemPrompt(
      "q4-churn-refund-audit",
      formatDiscoveredSdk(discoverTools("stripe billing refunds customers linear issues slack threads")),
    );

    for (const prompt of [healthClassic, healthCode]) {
      expect(prompt).toContain("top 10 accounts only");
      expect(prompt).toContain("usageDropPct");
      expect(prompt).toContain("Add 35 if usageDropPct >= 30");
      expect(prompt).toContain("accountCount is the number of accounts scored");
    }
    for (const prompt of [q4Classic, q4Code]) {
      expect(prompt).toContain("revenueAtRiskUsd is the sum of arrUsd over at-risk refunded accounts only");
      expect(prompt).toContain("do not use refund totals as revenue at risk");
    }
    expect(healthCode).toContain("ALWAYS return executable JavaScript");
    expect(q4Code).toContain("Never return raw JSON");
  });

  it("repairs an unreturned async IIFE that evaluates to null", async () => {
    const { runCodeModeLive } = await import("../src/lib/llm/live");
    completeOpenAI
      .mockResolvedValueOnce(
        turn({
          toolCalls: [{ id: "d1", name: "discover_tools", arguments: { query: "stripe refunds" } }],
        }),
      )
      .mockResolvedValueOnce(turn({ text: "(async () => { return { source: 'iife' }; })()" }))
      .mockResolvedValueOnce(turn({ text: 'return { source: "returned-directly" };' }));

    const events: StreamEvent[] = [];
    const result = await runCodeModeLive(
      "q4-churn-refund-audit",
      "Which Q4 refunded accounts still have open high-priority Linear bugs?",
      { provider: "openai", apiKey: "sk-test-abcdefghijklmnopqrstuvwxyz" },
      (event) => events.push(event),
    );

    expect(result.result).toEqual({ source: "returned-directly" });
    expect(events.some((event) => event.type === "sandbox_error")).toBe(true);
    expect(completeOpenAI).toHaveBeenCalledTimes(3);
  });
});
