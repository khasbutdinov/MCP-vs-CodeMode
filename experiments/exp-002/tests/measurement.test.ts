import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { authorize, profile } from "../src/capture";
import { limits, model, SCENARIOS, type Provider, type Obj, type Context } from "../src/contract";
import { demo } from "../src/demo";
import { openAI, payload } from "../src/live";
import { startNetwork, type Network } from "../src/network";
import { run, runPair } from "../src/run";
import { liveScenarioGuidance } from "../../exp-001/src/lib/scenarios/guidance";
import { HARD, hardInput, isHard } from "../src/hard";
import { MEDIUM, mediumInput, isMedium } from "../src/medium";

let net: Network;
before(async () => {
  net = await startNetwork();
});
after(async () => {
  await net.close();
});

test("paid capture fails closed before looking up a credential", () => {
  const noKey = () => {
    throw Error("Unexpected key lookup");
  };
  for (const args of [
    [],
    ["--confirm-paid"],
    ["--budget-usd=1"],
    ["--confirm-paid", "--budget-usd=Infinity"],
  ])
    assert.throws(() => authorize("pilot", args, noKey), /disabled/);
  assert.throws(() => authorize("pilot", ["--confirm-paid", "--budget-usd=0.02"], noKey), /small/);
});

test("the 40-call hard pilot changes only the team-wide model limit for both arms", async () => {
  const { dir, budget } = profile("hard", ["--turns=40"]);
  assert.notEqual(dir, profile("hard").dir);
  assert.equal(profile("hard").budget.turns, 20);
  assert.deepEqual(budget, { ...limits, turns: 40 });
  assert.throws(() => profile("main", ["--turns=40"]));
  assert.throws(() => profile("hard", ["--turns=400"]));
  const provider: Provider = {
    mode: "live",
    prepare({ role, tools, history }) {
      return {
        estimatedInput: 100,
        async execute(_signal, _maxOutput, account) {
          account({ input: 100, output: 1 });
          if (!tools.length) return { answer: role === "linear" ? { facts: [] } : {} };
          const name = role === "coordinator" ? "linear" : "linear.list_labels";
          const args = role === "coordinator" ? { task: "inspect" } : {};
          return { calls: [{ id: String(history.length), name, args }] };
        },
      };
    },
  };
  const pair = await runPair(net, provider, HARD[0].id, "AB", undefined, undefined, budget);
  for (const row of Object.values(pair.measurements)) {
    assert.equal(row.error, null);
    assert.equal(row.modelCalls, 40);
    assert.equal(row.trace.at(-1)?.name, "answer");
    assert.equal(row.trace.at(-1)?.finalOnly, true);
    assert.equal(row.billedInputTokens, 4000);
    assert.ok(row.mcpCalls < 64);
    assert.ok(!row.trace.some((s) => s.error));
  }
  assert.equal(pair.measurements.a2aMcp.a2aCalls, 1);
});

test("prompt parity, role boundaries, fresh histories and team-wide usage across all agents", async () => {
  for (const scenario of [...SCENARIOS, ...HARD, ...MEDIUM]) {
    const seen: Context[] = [];
    const provider: Provider = {
      mode: "live",
      prepare(ctx) {
        seen.push({ ...ctx, history: ctx.history.slice() });
        const local = demo.prepare(ctx);
        return {
          estimatedInput: 100,
          async execute(signal, maxOutput, account) {
            account({ input: 100, output: 12 });
            return local.execute(signal, maxOutput, account);
          },
        };
      },
    };
    const pair = await runPair(net, provider, scenario.id, "BA");
    const { directMcp: a, a2aMcp: b } = pair.measurements;
    assert.equal(a.modelCalls, 2);
    assert.equal(b.modelCalls, 2 + 2 * scenario.systems.length);
    for (const row of [a, b]) {
      assert.equal(row.match, true);
      assert.equal(row.billedInputTokens, row.modelCalls * 100);
      assert.equal(row.billedOutputTokens, row.modelCalls * 12);
      assert.doesNotMatch(JSON.stringify(row), /demoAnswer|demoFacts|instructions|rules|summary|task"|ids"/);
    }
    for (const ctx of seen) {
      const body = payload(ctx);
      assert.equal(body.model, model);
      assert.equal(ctx.input.question, scenario.question);
      if (isHard(scenario.id) || isMedium(scenario.id)) {
        assert.equal(
          ctx.input.rules,
          isMedium(scenario.id) ? mediumInput(scenario.id).rules : hardInput(scenario.id).rules,
        );
        assert.ok(!JSON.stringify(body).includes(scenario.id));
        if (!ctx.history.length)
          assert.doesNotMatch(JSON.stringify(body), /cus_0004|LIN-701|115920|170640|dep_1042/);
      } else assert.ok(ctx.input.rules.startsWith(liveScenarioGuidance(scenario.id)));
      assert.doesNotMatch(
        JSON.stringify(body),
        /scenarioId|"systems"|discoverQuery|groundTruth|codeMode|classicSummary/,
      );
      if (!ctx.history.length) assert.equal(body.messages.length, 2);
      if (ctx.role === "direct") assert.equal(ctx.tools.length, 32);
      else if (ctx.role === "coordinator") {
        assert.equal(ctx.tools.length, 5);
        assert.ok(ctx.tools.every((tool) => !tool.name.includes(".")));
      } else {
        assert.ok(ctx.tools.every((tool) => tool.name.startsWith(`${ctx.role}.`)));
        assert.doesNotMatch(
          String(body.messages[0].content),
          /exactly these top-level keys|Return one concise JSON object/,
        );
        assert.equal(body.response_format.type, "json_schema");
      }
      if (ctx.role === "direct" || ctx.role === "coordinator") {
        assert.equal(body.response_format.type, "json_object");
        assert.ok(String(body.messages[0].content).startsWith(ctx.input.rules));
      }
    }
  }
});

test("a coordinator cannot bypass A2A, a specialist cannot call another namespace", async () => {
  for (const violateCoordinator of [true, false]) {
    const fake: Provider = {
      mode: "demo",
      prepare({ role }) {
        const allowed = role === "coordinator" && !violateCoordinator;
        const call = { id: "1", name: allowed ? "stripe" : "github.list_check_runs", args: { task: "test" } };
        return { estimatedInput: 0, execute: async () => ({ calls: [call] }) };
      },
    };
    const row = await run(net, fake, SCENARIOS[1].id, "a2aMcp");
    assert.equal(row.match, false);
    assert.equal(row.error, "forbidden_tool");
    assert.equal(row.mcpCalls, 0);
    assert.equal(row.a2aCalls, violateCoordinator ? 0 : 1);
  }
});

function response(message: Obj, usage: unknown = { prompt_tokens: 101, completion_tokens: 17 }) {
  return Response.json({ model, usage, choices: [{ message }] });
}

test("direct and delegated agents can repair invalid arguments while keeping sibling results", async () => {
  const call = (id: string, name: string, args: Obj) => ({
    id,
    function: { name, arguments: JSON.stringify(args) },
  });
  for (const team of [false, true]) {
    const name = team ? "linear__list_labels" : "slack__list_users";
    const filter = team ? "bug" : "mira";
    let step = 0;
    const fake = openAI("dummy", async (_url, init) => {
      const req = JSON.parse(String(init?.body));
      if (team && req.response_format.type === "json_object") {
        if (req.messages.length === 2)
          return response({ tool_calls: [call("delegate", "linear", { task: "Look up labels" })] });
        assert.equal(JSON.parse(req.messages.at(-1).content).facts.length, 1);
        return response({ content: "{}" });
      }
      if (++step === 1)
        return response({
          tool_calls: [
            call("bad", name, { query: null, untrusted: "hidden" }),
            call("good", name, { query: filter }),
          ],
        });
      if (step === 2) {
        const [bad, good] = req.messages.slice(-2).map((m: Obj) => JSON.parse(String(m.content)));
        assert.equal(bad.error, "invalid_tool_arguments");
        assert.doesNotMatch(JSON.stringify(bad), /untrusted|hidden/);
        assert.equal(good.length, 1);
        return response({ tool_calls: [call("fixed", name, {})] });
      }
      assert.ok(JSON.parse(req.messages.at(-1).content).length > 1);
      return response({
        content: team ? JSON.stringify({ facts: [{ recordId: "test", fields: ["evidence=ok"] }] }) : "{}",
      });
    });
    const m = await run(net, fake, HARD[2].id, team ? "a2aMcp" : "directMcp");
    assert.equal(m.error, null);
    assert.equal(m.mcpCalls, 3);
    assert.equal(m.modelCalls, team ? 5 : 3);
    assert.equal(m.billedInputTokens, 101 * m.modelCalls);
    assert.equal(m.trace.filter((s) => s.error === "invalid_tool_arguments").length, 1);
    assert.doesNotMatch(JSON.stringify(m), /untrusted|hidden/);
    assert.equal(m.match, false);
  }
});

test("four concurrent specialists receive their full output allowance when the actual spend is low", async () => {
  let peak = 0,
    active = 0;
  const provider: Provider = {
    mode: "live",
    prepare(ctx) {
      return {
        estimatedInput: 100,
        async execute(signal, maxOutput, account) {
          peak = Math.max(peak, ++active);
          await new Promise((r) => setTimeout(r, 8));
          active--;
          account({ input: 100, output: 120 });
          return demo.prepare(ctx).execute(signal, maxOutput, account);
        },
      };
    },
  };
  const m = await run(net, provider, HARD[2].id, "a2aMcp");
  assert.equal(m.match, true);
  assert.equal(m.a2aCalls, 4);
  assert.equal(peak, 3);
  assert.ok(m.trace.filter((s) => s.kind === "model").every((s) => s.maxOutput === limits.perResponse));
  assert.equal(m.billedOutputTokens, m.modelCalls * 120);
});

test("the last turn is reserved for synthesis and cannot initiate more calls", async () => {
  for (const team of [false, true]) {
    const fake = openAI("dummy", async (_url, init) => {
      const req = JSON.parse(String(init?.body));
      if (!req.tools) {
        assert.equal(req.parallel_tool_calls, undefined);
        assert.match(req.messages.at(-1).content, /last available turn/);
        if (req.response_format.type === "json_schema") return response({ content: '{"facts":[]}' });
        if (team)
          assert.ok(
            req.messages.some((m: Obj) => m.role === "tool" && String(m.content).includes("turn_limit")),
          );
        return response({ content: "{}" });
      }
      const names = team ? ["linear", "github"] : ["slack__list_users"];
      return response({
        tool_calls: names.map((name, i) => ({
          id: String(i),
          function: { name, arguments: team ? '{"task":"test"}' : "{}" },
        })),
      });
    });
    const m = await run(net, fake, HARD[0].id, team ? "a2aMcp" : "directMcp", {
      ...limits,
      turns: team ? 3 : 2,
    });
    assert.equal(m.error, null);
    assert.equal(m.modelCalls, team ? 3 : 2);
    assert.equal(m.trace.at(-1)?.name, "answer");
    assert.equal(m.trace.at(-1)?.finalOnly, true);
    assert.equal(m.match, false);
  }
});

test("a full action budget still allows a final answer with no extra tool execution", async () => {
  const fake = openAI("dummy", async (_url, init) => {
    const req = JSON.parse(String(init?.body));
    if (req.tools)
      return response({
        tool_calls: [1, 2].map((i) => ({
          id: String(i),
          function: { name: "slack__list_users", arguments: "{}" },
        })),
      });
    assert.equal(JSON.parse(req.messages.at(-2).content).error, "tool_limit");
    return response({ content: "{}" });
  });
  const m = await run(net, fake, HARD[0].id, "directMcp", { ...limits, toolCalls: 1 });
  assert.equal(m.error, null);
  assert.equal(m.modelCalls, 2);
  assert.equal(m.mcpCalls, 1);
  assert.equal(m.trace.at(-1)?.finalOnly, true);
});

test("specialist evidence with unequal field counts reaches the coordinator over HTTP", async () => {
  const evidence = {
    facts: [
      { recordId: "a", fields: ["check=failed", "issue=123"] },
      { recordId: "b", fields: ["check=passed"] },
    ],
  };
  let step = 0;
  const provider = openAI("dummy", async (_target, init) => {
    const body = JSON.parse(String(init?.body));
    step++;
    if (step === 1)
      return response({
        tool_calls: [
          { id: "1", function: { name: "github", arguments: JSON.stringify({ task: "Inspect checks" }) } },
        ],
      });
    if (step === 2) {
      const format = body.response_format.json_schema;
      assert.equal(format.strict, true);
      assert.deepEqual(format.schema.properties.facts.items.required, ["recordId", "fields"]);
      return response({ content: JSON.stringify(evidence) });
    }
    assert.deepEqual(JSON.parse(body.messages.at(-1).content), evidence);
    return response({ content: "{}" });
  });
  const row = await run(net, provider, SCENARIOS[1].id, "a2aMcp");
  assert.equal(row.error, null);
  assert.equal(row.modelCalls, 3);
  assert.equal(row.trace.find((e) => e.kind === "a2a")?.records, 2);
  assert.doesNotMatch(JSON.stringify(row), /check=failed|issue=123/);
});

test("mocked Chat Completions preserves all parallel actions and books usage before invalid JSON", async () => {
  let calls = 0;
  const provider = openAI("dummy", async (_target, init) => {
    calls++;
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, model);
    assert.equal(body.parallel_tool_calls, true);
    assert.equal(body.max_completion_tokens, limits.perResponse);
    if (calls === 1)
      return response({
        tool_calls: ["github__list_check_runs", "linear__list_issues"].map((name, i) => ({
          id: String(i),
          function: { name, arguments: "{}" },
        })),
      });
    assert.equal(body.messages.filter((m: Obj) => m.role === "tool").length, 2);
    return response({ content: "invalid personal raw text" });
  });
  const row = await run(net, provider, SCENARIOS[1].id, "directMcp");
  assert.equal(calls, 2);
  assert.equal(row.mcpCalls, 2);
  assert.equal(row.modelCalls, 2);
  assert.equal(row.billedInputTokens, 202);
  assert.equal(row.billedOutputTokens, 34);
  assert.equal(row.error, "invalid_json");
  assert.equal(row.match, false);
  assert.doesNotMatch(JSON.stringify(row), /dummy|personal raw text/);
});

test("no invented usage, automatic retries or provider payloads on failure", async () => {
  for (const [error, reply] of [
    ["provider_http_429", new Response("raw private failure", { status: 429 })],
    ["missing_usage", response({ content: "{}" }, null)],
    ["missing_usage", response({ content: "{}" }, { prompt_tokens: 100 })],
  ] as const) {
    const row = await run(
      net,
      openAI("dummy", async () => reply),
      SCENARIOS[0].id,
      "directMcp",
    );
    assert.equal(row.error, error);
    assert.equal(row.match, false);
    assert.equal(row.modelCalls, 1);
    assert.equal(row.billedInputTokens, null);
    assert.equal(row.billedOutputTokens, null);
    assert.doesNotMatch(JSON.stringify(row), /dummy|private failure/);
  }
});

test("timeout and resource limits apply to the entire architecture", async () => {
  const id = SCENARIOS[0].id;
  const slow: Provider = {
    mode: "live",
    prepare: () => ({
      estimatedInput: 1,
      execute: (signal) =>
        new Promise((_, reject) =>
          signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
        ),
    }),
  };
  const timed = await run(net, slow, id, "directMcp", { ...limits, timeoutMs: 25 });
  assert.equal(timed.error, "timeout");
  assert.equal(timed.match, false);
  assert.equal(timed.billedInputTokens, null);
  const short = await run(net, demo, id, "a2aMcp", { ...limits, turns: 3 });
  assert.equal(short.error, "turn_limit");
  assert.equal(short.trace.filter((e) => e.kind === "script").length, 3);
  const limited = await run(net, demo, id, "a2aMcp", { ...limits, toolCalls: 3 });
  assert.equal(limited.error, "tool_limit");
  assert.equal(limited.mcpCalls, 0);
  let concurrent = 0,
    peak = 0;
  const mock: Provider = {
    mode: "live",
    prepare(ctx) {
      return {
        estimatedInput: 100,
        async execute(signal, maxOutput, account) {
          concurrent++;
          peak = Math.max(peak, concurrent);
          await new Promise((resolve) => setTimeout(resolve, 10));
          concurrent--;
          account({ input: 100, output: 1 });
          return demo.prepare(ctx).execute(signal, maxOutput, account);
        },
      };
    },
  };
  const shared = await run(net, mock, id, "a2aMcp", { ...limits, input: 300, parallel: 2 });
  assert.equal(shared.error, "token_limit");
  assert.equal(shared.billedInputTokens, 300);
  assert.equal(peak, 2);
});
