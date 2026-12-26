import { describe, expect, it } from "vitest";
import { SCENARIOS } from "../src/lib/scenarios/catalog";
import { DISCOVER_DEFAULT_LIMIT, DISCOVER_TOOLS_SCHEMA, discoverTools } from "../src/lib/tools/discover";
import { listTools } from "../src/lib/tools/registry";

function namespacesOf(query: string, limit?: number): Set<string> {
  return new Set(discoverTools(query, limit).map((tool) => tool.namespace));
}

function namesOf(query: string, limit?: number): string[] {
  return discoverTools(query, limit).map((tool) => tool.name);
}

describe("discover_tools recall", () => {
  it("advertises a lean 3-12 stub window instead of the old top-5 cap", () => {
    expect(DISCOVER_DEFAULT_LIMIT).toBe(12);
    expect(DISCOVER_TOOLS_SCHEMA.description).toMatch(/3-12/);
    expect(DISCOVER_TOOLS_SCHEMA.inputSchema.properties?.limit?.description).toMatch(/3 and 12/);
  });

  it("returns Stripe, Linear, and Slack tools for a Q4 refund and churn query", () => {
    const query = "Which Q4 refunded accounts still have open high-priority Linear bugs, what Slack threads corroborate churn risk, and what ARR is at risk?";
    const found = discoverTools(query);
    const namespaces = new Set(found.map((tool) => tool.namespace));
    expect(namespaces.has("stripe")).toBe(true);
    expect(namespaces.has("linear")).toBe(true);
    expect(namespaces.has("slack")).toBe(true);
    expect(namesOf(query)).toContain("stripe.list_refunds");
    expect(namesOf(query)).toContain("stripe.list_customers");
    expect(found.length).toBeLessThanOrEqual(12);
    expect(found.length).toBeLessThan(listTools().length);
  });

  it("returns Telemetry, GitHub, and Slack tools for an incident spike query", () => {
    const query = "Match the December 18 error spike to the production deployment and identify the culprit commit, with Slack corroboration.";
    const namespaces = namespacesOf(query);
    expect(namespaces.has("telemetry")).toBe(true);
    expect(namespaces.has("github")).toBe(true);
    expect(namespaces.has("slack")).toBe(true);
    expect(namesOf(query)).toContain("telemetry.query_errors");
    expect(namesOf(query)).toContain("github.list_deployments");
  });

  it("returns Stripe, Linear, and Telemetry tools for an account-health query", () => {
    const query = "Score every account by usage drop, billing problems, and open tickets, then return the top 10 accounts in a ranked risk list.";
    const namespaces = namespacesOf(query);
    expect(namespaces.has("stripe")).toBe(true);
    expect(namespaces.has("linear")).toBe(true);
    expect(namespaces.has("telemetry")).toBe(true);
    expect(namesOf(query)).toContain("stripe.list_customers");
    expect(namesOf(query)).toContain("stripe.list_invoices");
    expect(namesOf(query)).toContain("telemetry.query_metrics");
    expect(namesOf(query)).toContain("linear.list_issues");
  });

  it("returns GitHub and Linear tools for PR velocity triage", () => {
    const query = "Which open GitHub pull requests are failing CI and still linked to stale Linear issues?";
    const namespaces = namespacesOf(query);
    expect(namespaces.has("github")).toBe(true);
    expect(namespaces.has("linear")).toBe(true);
    expect(namesOf(query)).toContain("github.list_pull_requests");
    expect(namesOf(query)).toContain("github.list_check_runs");
  });

  it("does not let one namespace crowd out the others on a multi-domain query", () => {
    const query = "stripe billing refunds arr mrr telemetry error spikes fingerprint github deployments sha rollback slack incident threads linear tickets";
    const found = discoverTools(query);
    const counts = new Map<string, number>();
    for (const tool of found) counts.set(tool.namespace, (counts.get(tool.namespace) ?? 0) + 1);

    expect([...counts.keys()].sort()).toEqual(["github", "linear", "slack", "stripe", "telemetry"]);
    for (const count of counts.values()) {
      expect(count).toBeGreaterThanOrEqual(1);
      expect(count).toBeLessThan(found.length);
    }
    expect(found.length).toBeLessThanOrEqual(12);
  });

  it("recalls every scenario discoverQuery across the namespaces that scenario names", () => {
    const expected: Record<string, string[]> = {
      "q4-churn-refund-audit": ["stripe", "linear", "slack"],
      "pr-velocity-stale-triage": ["github", "linear"],
      "incident-root-cause": ["telemetry", "github", "slack"],
      "enterprise-health-scoring": ["stripe", "linear", "telemetry"],
    };

    for (const scenario of SCENARIOS) {
      const namespaces = namespacesOf(scenario.discoverQuery);
      for (const namespace of expected[scenario.id] ?? []) {
        expect(namespaces.has(namespace), `${scenario.id} missing ${namespace}`).toBe(true);
      }
    }
  });

  it("still diversifies namespaces when the caller asks for only five stubs", () => {
    const q4 = namespacesOf(
      "Which Q4 refunded accounts still have open high-priority Linear bugs, what Slack threads corroborate churn risk, and what ARR is at risk?",
      5,
    );
    expect(q4.has("stripe")).toBe(true);
    expect(q4.has("linear")).toBe(true);
    expect(q4.has("slack")).toBe(true);

    const incident = namespacesOf(
      "Match the December 18 error spike to the production deployment and identify the culprit commit, with Slack corroboration.",
      5,
    );
    expect(incident.has("telemetry")).toBe(true);
    expect(incident.has("github")).toBe(true);
    expect(incident.has("slack")).toBe(true);
  });
});
