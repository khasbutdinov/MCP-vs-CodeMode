import { describe, expect, it } from "vitest";
import { DATASET } from "../src/lib/data/dataset";
import { executeTool } from "../src/lib/tools/handlers";
import { allSchemaTokenCost, listTools, NAMESPACES } from "../src/lib/tools/registry";
import { discoverTools } from "../src/lib/tools/discover";
import { SCENARIOS } from "../src/lib/scenarios/catalog";

describe("32-tool registry", () => {
  it("registers exactly 32 tools across five namespaces", () => {
    const tools = listTools();
    expect(tools).toHaveLength(32);
    for (const ns of NAMESPACES) {
      expect(tools.some((t) => t.namespace === ns)).toBe(true);
    }
    expect(new Set(tools.map((t) => t.name)).size).toBe(32);
  });

  it("gives every tool a JSON Schema and a non-trivial token cost", () => {
    for (const tool of listTools()) {
      expect(tool.inputSchema.type).toBe("object");
      expect(tool.description.length).toBeGreaterThan(20);
    }
    expect(allSchemaTokenCost()).toBeGreaterThan(1500);
  });

  it("executes real handlers against the deterministic dataset", () => {
    const customers = executeTool("stripe.list_customers", { limit: 100 });
    expect(customers.ok).toBe(true);
    if (customers.ok) expect((customers.data as unknown[]).length).toBeGreaterThanOrEqual(40);

    const refunds = executeTool("stripe.list_refunds", {
      created_gte: "2026-10-01T00:00:00.000Z",
      created_lte: "2026-12-31T23:59:59.999Z",
    });
    expect(refunds.ok).toBe(true);
    if (refunds.ok) expect((refunds.data as unknown[]).length).toBe(7);

    const missing = executeTool("github.get_commit", { sha: "does-not-exist" });
    expect(missing.ok).toBe(false);
  });

  it("keeps at least 40 enterprise accounts and rich operational records", () => {
    expect(DATASET.customers.length).toBeGreaterThanOrEqual(40);
    expect(DATASET.pulls.length).toBeGreaterThan(5);
    expect(DATASET.issues.length).toBeGreaterThan(10);
    expect(DATASET.errors.length).toBeGreaterThan(3);
    expect(DATASET.slack.length).toBeGreaterThan(5);
  });

  it("discovers 3-5 relevant tools for every scenario", () => {
    for (const scenario of SCENARIOS) {
      const found = discoverTools(scenario.discoverQuery, 5);
      expect(found.length).toBeGreaterThanOrEqual(3);
      expect(found.length).toBeLessThanOrEqual(5);
    }
  });
});
