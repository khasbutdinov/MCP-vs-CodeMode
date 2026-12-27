import assert from "node:assert/strict";
import test from "node:test";
import { methods, SCENARIOS } from "../src/contract";
import { demo } from "../src/demo";
import { startNetwork } from "../src/network";
import { runPair } from "../src/run";
import { score } from "../src/score";

test("fresh direct and delegated HTTP paths solve all four fixtures, without billing", async (t) => {
  const net = await startNetwork();
  t.after(net.close);
  for (const [i, scenario] of SCENARIOS.entries()) {
    const pair = await runPair(net, demo, scenario.id, i % 2 ? "BA" : "AB");
    for (const method of methods) {
      const row = pair.measurements[method];
      assert.equal(row.error, null, JSON.stringify(row.trace));
      assert.equal(row.match, true, JSON.stringify(row.demoAnswer));
      assert.equal(row.modelCalls, 0);
      assert.equal(row.billedInputTokens, null);
      assert.equal(row.billedOutputTokens, null);
      assert.deepEqual(row.missingSystems, []);
      assert.equal(row.a2aCalls, method === "directMcp" ? 0 : scenario.systems.length);
      assert.equal(row.mcpCalls, [4, 3, 3, 5][i]);
      for (const span of row.trace) {
        if (span.kind === "mcp") {
          assert.equal(span.wire?.method, "tools/call");
          assert.ok(span.actor === "direct" || span.name.startsWith(`${span.actor}.`));
          if (method === "a2aMcp")
            assert.equal(row.trace.find((e) => e.id === span.parent)?.name, span.actor);
        }
        if (span.kind === "a2a") {
          assert.equal(span.wire?.method, "SendMessage");
          assert.equal(span.actor, "coordinator");
          assert.ok(span.ids?.length);
        }
        if (span.wire) assert.equal(span.wire.status, 200);
      }
      assert.ok(row.demoAnswer);
      const answer = structuredClone(row.demoAnswer);
      if (i === 0) {
        assert.equal(row.slackEvidence, true);
        const accounts = answer.accounts as { slackThreads: unknown[] }[];
        accounts[0].slackThreads = [];
        assert.deepEqual(score(scenario.id, answer), { match: true, rankOrder: null, slackEvidence: false });
      }
      if (i === 3) {
        assert.equal(row.rankOrder, true);
        (answer.ranked as unknown[]).reverse();
        assert.deepEqual(score(scenario.id, answer), { match: true, rankOrder: false, slackEvidence: null });
      }
    }
    assert.deepEqual(pair.measurements.directMcp.demoAnswer, pair.measurements.a2aMcp.demoAnswer);
  }
});
