import assert from "node:assert/strict";
import { test } from "node:test";
import { liveScenarioGuidance } from "../../exp-001/src/lib/scenarios/guidance";
import {
  type Context,
  limits,
  maxRunUsd,
  model,
  type Provider,
  SCENARIOS,
  schemas,
  type Turn,
} from "../../exp-002/src/contract";
import { openAI } from "../../exp-002/src/live";
import { authorize } from "../src/capture";
import { catalog, connect, makeSearch, searchTool, sizes } from "../src/catalog";
import { control, run, topics } from "../src/run";
import { enoughBudget, plan, schedule, type Study, summarize, sweep } from "../src/study";

test("catalogs nest, include every original definition at 32, and reserve discovery for the client", () => {
  let prev: string[] = [];
  for (const size of sizes) {
    const names = catalog(size).map((t) => t.name);
    assert.equal(new Set(names).size, size);
    assert.ok(prev.every((n) => names.includes(n)));
    assert.ok(!names.includes(searchTool.name));
    prev = names;
  }
  assert.deepEqual(
    catalog(32),
    schemas.toSorted((a, b) => a.name.localeCompare(b.name, "en")),
  );
  assert.throws(() => catalog(0), /unknown_size/);
});

test("all additional list and get pairs serve related records over MCP and validate arguments", async () => {
  const mcp = await connect(96);
  const signal = AbortSignal.timeout(10000);
  try {
    const orig = new Set(schemas.map((t) => t.name));
    const tools = mcp.tools.filter((t) => !orig.has(t.name));
    assert.equal(tools.length, 64);
    for (const t of tools.filter((t) => t.name.includes(".get_"))) {
      const list = tools.find(
        (u) => u.name.includes(".list_") && JSON.stringify(t.inputSchema).includes(u.name),
      );
      assert.ok(list, t.name);
      const { data } = await mcp.call(list.name, { region: "EU", active: true }, signal);
      assert.ok(Array.isArray(data) && data.length);
      assert.ok(data.every((r) => r.region === "EU" && r.active));
      assert.deepEqual((await mcp.call(t.name, { id: data[0].id }, signal)).data, data[0]);
      assert.ok((await mcp.call(t.name, {}, signal)).error);
    }
  } finally {
    await mcp.close();
  }
});

test("lexical discovery caps results and returns no inventions or names outside the catalog", () => {
  for (const size of sizes) {
    const tools = catalog(size);
    const search = makeSearch(tools);
    assert.deepEqual(search("zzunseenword"), []);
    assert.equal(search("list issues slack stripe github").length, 6);
    for (const t of tools) {
      assert.ok(search(t.name).includes(t.name), t.name);
    }
    if (size <= 32) assert.deepEqual(search("warehouses"), []);
  }
});

test("each task runs at every size, with both arm orders balanced by task and size", () => {
  assert.equal(schedule.length, 24);
  assert.equal(new Set(schedule.map((s) => s.id + s.size)).size, 24);
  for (const id of topics.map((t) => t.id))
    assert.equal(schedule.filter((s) => s.id === id && s.order[0] === "static").length, 3);
  for (const size of sizes)
    assert.equal(schedule.filter((s) => s.size === size && s.order[0] === "static").length, 2);
});

test("all 24 offline pairs take the same data route and pass the original checker without provider calls", async () => {
  const study = await sweep(control, "test");
  assert.equal(study.runs.length, 48);
  const summary = summarize(study);
  assert.equal(summary.thresholds, null);
  assert.equal(summary.uncachedUsd, null);
  for (const r of study.runs) {
    assert.equal(r.error, undefined);
    assert.ok(r.match, r.id);
    assert.equal(r.usage, null);
    assert.ok(r.proxy && r.proxy.input > 0 && r.proxy.output > 0);
    assert.equal(r.trace[0].schemas, r.mode === "static" ? r.size : 1);
    if (r.mode === "static") {
      assert.ok(r.trace.every((t) => t.schemas === r.size));
      continue;
    }
    const other = study.runs.find((v) => v.mode === "static" && v.size === r.size && v.id === r.id);
    assert.ok(other);
    const actions = r.trace.flatMap((t) => t.actions);
    assert.deepEqual(
      actions.filter((a) => a.name !== searchTool.name).map((a) => a.name),
      other.trace.flatMap((t) => t.actions.map((a) => a.name)),
    );
    const revealed = new Set<string>();
    for (const t of r.trace) {
      assert.equal(t.schemas, revealed.size + 1);
      for (const a of t.actions) {
        if (a.matches) for (const n of a.matches) revealed.add(n);
        else assert.ok(revealed.has(a.name));
      }
    }
  }
});

function stub(next: (c: Context) => Turn): Provider {
  return {
    mode: "live",
    prepare(ctx) {
      return {
        estimatedInput: 200,
        async execute(_signal, _max, account) {
          account({ input: 100, output: 20, cached: 30 });
          return next(ctx);
        },
      };
    },
  };
}
const discovery = { id: "d", name: searchTool.name, args: { query: "refunds" } };
const hidden = { id: "r", name: "stripe.list_refunds", args: {} };
test("a tool cannot be used before discovery or in the same turn as discovery", async () => {
  const mcp = await connect(32);
  try {
    for (const calls of [[hidden], [discovery, hidden]]) {
      const row = await run(
        mcp,
        stub(() => ({ calls })),
        "dynamic",
        topics[0].id,
      );
      assert.equal(row.error, "forbidden_tool");
      assert.equal(row.match, false);
      assert.deepEqual(row.usage, { input: 100, output: 20, cached: 30 });
    }
    const normal = await run(
      mcp,
      stub(() => ({ calls: [discovery] })),
      "static",
      topics[0].id,
    );
    assert.equal(normal.error, "forbidden_tool");
  } finally {
    await mcp.close();
  }
});

test("the live adapter sends shared instructions, exposes new schemas on later turns and bills search", async () => {
  const mcp = await connect(32);
  const bodies: Record<string, unknown>[] = [];
  const send: typeof fetch = async (_, opts) => {
    bodies.push(JSON.parse(String(opts?.body)));
    const c = [discovery, hidden][bodies.length - 1];
    const message = c
      ? {
          tool_calls: [
            { id: c.id, function: { name: c.name.replaceAll(".", "__"), arguments: JSON.stringify(c.args) } },
          ],
        }
      : { content: "{}" };
    return Response.json({
      model,
      usage: { prompt_tokens: 250, completion_tokens: 24, prompt_tokens_details: { cached_tokens: 100 } },
      choices: [{ message }],
    });
  };
  try {
    const r = await run(mcp, openAI("offline-test", send), "dynamic", topics[0].id);
    assert.equal(r.error, undefined);
    assert.equal(r.match, false);
    assert.ok(r.differences?.includes("revenueAtRiskUsd"));
    assert.deepEqual(r.usage, { input: 750, output: 72, cached: 300 });
    assert.equal(r.proxy, null);
    const first = JSON.stringify(bodies[0]);
    assert.doesNotMatch(first, /stripe__list_refunds|discoverQuery|revenueAtRiskUsd":\d+/);
    assert.equal(bodies.length, 3);
    assert.match(JSON.stringify(bodies[1].tools), /stripe__list_refunds/);
    assert.deepEqual(bodies[1].tools, bodies[2].tools);
    await run(mcp, openAI("offline-test", send), "static", topics[0].id);
    assert.deepEqual(bodies[3].messages, bodies[0].messages);
    assert.equal((bodies[3].tools as unknown[]).length, 32);
    const prompt = bodies[0].messages as { content: string }[];
    assert.equal(prompt[1].content, SCENARIOS[0].question);
    assert.ok(prompt[0].content.startsWith(liveScenarioGuidance(topics[0].id)));
  } finally {
    await mcp.close();
  }
});

test("bad replies retain usage, missing usage stops the batch and no retry occurs", async () => {
  const mcp = await connect(12);
  try {
    const invalid = openAI("offline-test", async () =>
      Response.json({
        model,
        usage: { prompt_tokens: 70, completion_tokens: 11 },
        choices: [{ message: { content: "{" } }],
      }),
    );
    const row = await run(mcp, invalid, "static", topics[1].id);
    assert.equal(row.error, "invalid_json");
    assert.equal(row.usage?.input, 70);
  } finally {
    await mcp.close();
  }
  let n = 0;
  const unavailable = openAI("offline-test", async () => {
    n++;
    return new Response("", { status: 429 });
  });
  const checkpoints: number[] = [];
  await assert.rejects(
    sweep(unavailable, "test", 2, (s) => {
      checkpoints.push(s.runs.length);
    }),
    /Usage unavailable/,
  );
  assert.deepEqual(checkpoints, [0, 1]);
  assert.equal(n, 1);
});

test("final turn and tool-call limits are enforced", async () => {
  const mcp = await connect(12);
  try {
    const final = await run(
      mcp,
      stub((c) => (c.tools.length ? { calls: [discovery] } : { answer: {} })),
      "dynamic",
      topics[0].id,
    );
    assert.equal(final.trace.length, limits.turns);
    assert.equal(final.trace.at(-1)?.schemas, 0);
    const excess = await run(
      mcp,
      stub(() => ({ calls: Array(limits.toolCalls + 1).fill(discovery) })),
      "dynamic",
      topics[2].id,
    );
    assert.equal(excess.error, "tool_limit");
  } finally {
    await mcp.close();
  }
});
test("no key access until both flags are validated and a pair can be reserved", () => {
  for (const args of [
    [],
    ["--confirm-paid"],
    ["--budget-usd=3"],
    ["--confirm-paid", "--budget-usd=0.01"],
    ["--confirm-paid", "--budget-usd=NaN"],
  ]) {
    assert.throws(() => authorize(args, () => assert.fail("unexpected key read")), /disabled/);
  }
  assert.equal(
    authorize(["--confirm-paid", "--budget-usd=2", "--use-exp-002-key"], (prev) =>
      prev ? "offline-test" : undefined,
    ).cap,
    2,
  );
  assert.equal(enoughBudget(1, 1 + 2 * maxRunUsd), true);
  assert.equal(enoughBudget(1, 1.001), false);
});

test("thresholds require sustained savings and quality parity, and reject partial or mixed data", () => {
  const data: Study = {
    kind: "live",
    startedAt: "test",
    revision: "test",
    plan,
    runs: schedule.flatMap(({ order, id, size }) =>
      order.map((mode) => ({
        id,
        mode,
        size,
        startedAt: "test",
        trace: [],
        proxy: null,
        usage: { input: mode === "dynamic" ? 80 : 90, output: 10 },
        match: mode === "static" || size !== 16,
        elapsedMs: mode === "dynamic" && size >= 64 ? 80 : 90,
      })),
    ),
  };
  assert.deepEqual(summarize(data).thresholds, { tokens: 24, time: 64, both: 64 });
  const last = data.runs.find((r) => r.mode === "dynamic" && r.size === 96);
  assert.ok(last);
  last.match = false;
  assert.deepEqual(summarize(data).thresholds, { tokens: null, time: null, both: null });
  last.proxy = { input: 1, output: 1 };
  assert.throws(() => summarize(data), /Incomplete/);
  assert.throws(() => summarize({ ...data, runs: data.runs.slice(1) }), /Incomplete/);
});
