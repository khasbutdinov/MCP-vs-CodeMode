import { describe, expect, it } from "vitest";
import { executeTool } from "../src/lib/tools/handlers";
import { formatDiscoveredSdk, discoverTools } from "../src/lib/tools/discover";
import { listTools, toSdkStub } from "../src/lib/tools/registry";
import { declaredReturnKeys, TOOL_RETURN_SPECS, toolReturnTypeExpr } from "../src/lib/tools/sdk-returns";
import { runInSandbox } from "../src/lib/sandbox/run";
import { SCENARIOS } from "../src/lib/scenarios/catalog";

const SAMPLE_ARGS: Record<string, Record<string, unknown>> = {
  "github.list_pull_requests": { state: "all", limit: 30 },
  "github.get_pull_request": { pull_number: 1878 },
  "github.list_commits": { limit: 30 },
  "github.get_commit": { sha: "9f3c1a2" },
  "github.list_check_runs": {},
  "github.list_deployments": {},
  "github.list_reviews": {},
  "linear.list_issues": { state: "open", limit: 200 },
  "linear.get_issue": { issue_id: "LIN-441" },
  "linear.search_issues": { query: "invoice", limit: 25 },
  "linear.list_comments": { issue_id: "LIN-441" },
  "linear.list_projects": {},
  "linear.get_team": { team: "ENG" },
  "linear.list_labels": {},
  "stripe.list_customers": { limit: 100 },
  "stripe.get_customer": { customer_id: "cus_0001" },
  "stripe.list_invoices": { limit: 200 },
  "stripe.get_invoice": { invoice_id: "in_0001" },
  "stripe.list_refunds": { limit: 100 },
  "stripe.list_subscriptions": {},
  "stripe.list_charges": { limit: 100 },
  "slack.list_channels": {},
  "slack.search_messages": { query: "refund", limit: 50 },
  "slack.get_thread": { channel: "incidents", thread_ts: "1734531720.000700" },
  "slack.get_channel_history": { channel: "cs-escalations", limit: 50 },
  "slack.list_users": {},
  "telemetry.query_errors": {},
  "telemetry.get_error_group": { error_id: "err_hmac" },
  "telemetry.query_metrics": { metric: "api_requests" },
  "telemetry.list_services": {},
  "telemetry.list_alerts": {},
  "telemetry.get_trace": { fingerprint: "hmac_verification_failed" },
};

const UNTYPED_RETURN = /Promise<\s*(any|unknown)\s*>|:\s*(any|unknown)\b/;

function collectRuntimeKeys(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) collectRuntimeKeys(item, into);
    return into;
  }
  if (value && typeof value === "object") {
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      into.add(key);
      collectRuntimeKeys(nested, into);
    }
  }
  return into;
}

describe("typed Code Mode discovery stubs", () => {
  it("declares a concrete return type for every registered tool", () => {
    const tools = listTools();
    expect(Object.keys(TOOL_RETURN_SPECS).sort()).toEqual(tools.map((tool) => tool.name).sort());

    for (const tool of tools) {
      const stub = toSdkStub(tool);
      const returnType = toolReturnTypeExpr(tool.name);
      expect(stub).toContain(`Promise<${returnType}>`);
      expect(stub).not.toMatch(UNTYPED_RETURN);
      expect(stub).not.toContain("Promise<any>");
      expect(stub).not.toContain("Promise<unknown>");
    }
  });

  it("includes exact return interfaces in grouped live discovery stubs", () => {
    for (const scenario of SCENARIOS) {
      const found = discoverTools(scenario.discoverQuery, 5);
      const grouped = formatDiscoveredSdk(found);
      expect(grouped).not.toMatch(UNTYPED_RETURN);
      for (const item of found) {
        expect(grouped).toContain(`Promise<${toolReturnTypeExpr(item.name)}>`);
        for (const key of declaredReturnKeys(item.name)) {
          expect(grouped).toContain(key);
        }
      }
    }
  });

  it("represents every runtime JSON key from each mock tool in its discovery stub", () => {
    for (const tool of listTools()) {
      const args = SAMPLE_ARGS[tool.name];
      expect(args, `missing sample args for ${tool.name}`).toBeTruthy();
      const result = executeTool(tool.name, args);
      expect(result.ok, `${tool.name} failed: ${result.ok ? "" : result.error}`).toBe(true);
      if (!result.ok) continue;

      const runtimeKeys = [...collectRuntimeKeys(result.data)].sort();
      const stub = toSdkStub(tool);
      const declared = new Set(declaredReturnKeys(tool.name));

      if (toolReturnTypeExpr(tool.name) === "string[]") {
        expect(runtimeKeys).toEqual([]);
        expect(Array.isArray(result.data)).toBe(true);
        continue;
      }

      expect(runtimeKeys.length).toBeGreaterThan(0);
      for (const key of runtimeKeys) {
        expect(declared.has(key), `${tool.name} runtime key ${key} missing from return interfaces`).toBe(true);
        expect(stub).toContain(key);
      }
      for (const key of declared) {
        expect(stub).toContain(key);
      }
    }
  });

  it("returns the same bare JSON shapes through the sandbox bindings", async () => {
    const sandbox = await runInSandbox(`
      const refunds = await stripe.list_refunds({ limit: 1 });
      const issues = await linear.list_issues({ state: "open", limit: 1 });
      const deploys = await github.list_deployments({ environment: "production" });
      const trace = await telemetry.get_trace({ fingerprint: "hmac_verification_failed" });
      return {
        refundKeys: Object.keys(refunds[0]).sort(),
        issueKeys: Object.keys(issues[0]).sort(),
        deployKeys: Object.keys(deploys[0]).sort(),
        traceKeys: Object.keys(trace).sort(),
        spanKeys: Object.keys(trace.spans[0]).sort(),
        refundIsArray: Array.isArray(refunds),
      };
    `);
    expect(sandbox.ok).toBe(true);
    expect(sandbox.result).toEqual({
      refundKeys: ["amount_usd", "created", "customer", "id", "invoice", "reason", "status"],
      issueKeys: [
        "assignee",
        "createdAt",
        "description",
        "id",
        "identifier",
        "labels",
        "priority",
        "state",
        "team",
        "title",
        "updatedAt",
        "url",
      ],
      deployKeys: ["created_at", "creator", "environment", "id", "service", "sha", "status"],
      traceKeys: ["fingerprint", "release_sha", "service", "spans", "trace_id"],
      spanKeys: ["duration_ms", "name"],
      refundIsArray: true,
    });
  });
});
