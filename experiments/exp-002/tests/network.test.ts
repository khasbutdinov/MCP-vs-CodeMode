import assert from "node:assert/strict";
import test from "node:test";
import { executeToolOrThrow } from "../../exp-001/src/lib/tools/registry";
import { schemas, protocol, NAMESPACES } from "../src/contract";
import { startNetwork } from "../src/network";
import { facts } from "../src/contract";

test("A2A transmits records with different fields without positional columns", async (t) => {
  const net = await startNetwork();
  t.after(net.close);
  const evidence = {
    facts: [
      { recordId: "123", fields: ["check=failed", "count=2", "labels=urgent"] },
      { recordId: "124", fields: ["check=pending"] },
    ],
  };
  const reply = await net.send("github", { question: "test", rules: "test" }, async () => facts(evidence), {
    method: "",
  });
  assert.deepEqual(reply, evidence);
  assert.throws(() => facts({ facts: [{ recordId: "123", fields: [42] }] }), /invalid_facts/);
  assert.throws(() => facts({ facts: [{ recordId: "", fields: [] }] }), /invalid_facts/);
  assert.throws(() => facts({ flagged: [] }), /invalid_facts/);
});

const args: Record<string, Record<string, unknown>> = {
  "github.get_pull_request": { pull_number: 1842 },
  "github.get_commit": { sha: "9f3c1a2" },
  "linear.get_issue": { issue_id: "LIN-441" },
  "linear.list_comments": { issue_id: "LIN-441" },
  "linear.search_issues": { query: "SSO" },
  "linear.get_team": { team: "ENG" },
  "stripe.get_customer": { customer_id: "cus_0001" },
  "stripe.get_invoice": { invoice_id: "in_0001" },
  "slack.search_messages": { query: "churn" },
  "slack.get_thread": { channel: "incidents", thread_ts: "1734531720.000700" },
  "slack.get_channel_history": { channel: "incidents" },
  "telemetry.get_error_group": { error_id: "err_hmac" },
  "telemetry.get_trace": { fingerprint: "hmac_verification_failed" },
};

test("MCP discovery and all 32 calls match the original registry. A2A routes five messages", async (t) => {
  const net = await startNetwork();
  t.after(net.close);
  assert.deepEqual(net.tools, schemas);
  assert.deepEqual(
    net.delegates.map((d) => d.name),
    NAMESPACES,
  );
  assert.equal(net.discovery.requests.filter((w) => w.method.endsWith("agent-card.json")).length, 5);
  assert.ok(net.discovery.requests.some((w) => w.method === "tools/list" && w.status === 200));
  for (const tool of schemas) {
    const params = args[tool.name] ?? {};
    const wire = { method: "" };
    assert.deepEqual(
      await net.call(tool.name, params, wire),
      executeToolOrThrow(tool.name, params),
      tool.name,
    );
    assert.deepEqual(wire, { method: "tools/call", status: 200, version: protocol.mcp });
  }
  for (const ns of NAMESPACES) {
    const wire = { method: "" };
    const input = { question: "test", rules: "example", task: ns };
    const result = await net.send(
      ns,
      input,
      async (body) => {
        assert.deepEqual(body, input);
        assert.notEqual(body, input);
        return { facts: [{ recordId: "001", name: body.task }] };
      },
      wire,
    );
    assert.deepEqual(result, { facts: [{ recordId: "001", name: ns }] });
    assert.deepEqual(wire, { method: "SendMessage", status: 200, version: protocol.a2a });
  }
  await assert.rejects(net.call("github.get_commit", {}, { method: "" }), /invalid_tool_arguments/);
  await assert.rejects(net.call("github.get_commit", { sha: "missing" }, { method: "" }), /tool_error/);
});
