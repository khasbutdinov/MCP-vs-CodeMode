import { describe, expect, it } from "vitest";
import { POST as benchmarkPost } from "../src/app/api/benchmark/route";
import { POST as sandboxPost } from "../src/app/api/sandbox/route";
import { buildBenchmarkRequestBody } from "../src/lib/benchmark-request";
import { getDefaultScript } from "../src/lib/scenarios/scripts";

function jsonRequest(url: string, body: unknown, ip: string): Request {
  return new Request(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-forwarded-for": ip,
    },
    body: JSON.stringify(body),
  });
}

describe("/api/benchmark script lockdown", () => {
  it("does not include a script on the UI benchmark request body", () => {
    expect(buildBenchmarkRequestBody("q4-churn-refund-audit")).toEqual({
      scenarioId: "q4-churn-refund-audit",
    });
  });

  it("rejects a custom script payload without an API key", async () => {
    const res = await benchmarkPost(
      jsonRequest(
        "http://localhost/api/benchmark",
        {
          scenarioId: "q4-churn-refund-audit",
          script: "return { hacked: true };",
        },
        "benchmark-script-reject",
      ),
    );
    expect(res.status).toBe(400);
    const payload = (await res.json()) as { error?: string };
    expect(payload.error).toMatch(/script/i);
    expect(payload.error).toMatch(/\/api\/sandbox/);
  });

  it("rejects a custom script even when a live API key is present", async () => {
    const req = new Request("http://localhost/api/benchmark", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-forwarded-for": "benchmark-script-reject-live",
        "x-llm-provider": "openai",
        "x-llm-key": "sk-test-abcdefghijklmnopqrstuvwxyz",
      },
      body: JSON.stringify({
        scenarioId: "q4-churn-refund-audit",
        script: getDefaultScript("q4-churn-refund-audit"),
      }),
    });
    const res = await benchmarkPost(req);
    expect(res.status).toBe(400);
  });

  it("still accepts a sandbox re-run of an edited script", async () => {
    const res = await sandboxPost(
      jsonRequest(
        "http://localhost/api/sandbox",
        { script: "return { source: 'sandbox-rerun', n: 1 + 1 };" },
        "sandbox-rerun-ok",
      ),
    );
    expect(res.status).toBe(200);
    const payload = (await res.json()) as { ok?: boolean; result?: { source?: string; n?: number } };
    expect(payload.ok).toBe(true);
    expect(payload.result).toEqual({ source: "sandbox-rerun", n: 2 });
  });
});
