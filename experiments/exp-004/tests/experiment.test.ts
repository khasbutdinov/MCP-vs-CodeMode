import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { object, type Obj } from "../../exp-002/src/contract";
import { connect } from "../../exp-003/src/catalog";
import { run } from "../../exp-003/src/run";
import { authorize, recorder } from "../src/capture";
import { allowance, arms, cost, full, guard, pairReserve, plan, receipt, schedule } from "../src/policy";
import { adapter, http, type Send } from "../src/provider";
import { summarize, sweep, type Study } from "../src/study";
import { publish } from "../src/site";

const usage = (read = 0, write = 0, input = 4096, output = 100) => ({
  input_tokens: input,
  output_tokens: output,
  total_tokens: input + output,
  input_tokens_details: {
    cached_tokens: read,
    cache_write_tokens: write,
    cache_write_tokens_details: { ttl_30m_tokens: write, ttl_12h_tokens: 0 },
  },
});
const message = (text: string) => ({
  type: "message",
  role: "assistant",
  content: [{ type: "output_text", text }],
});
const body = (text = "{}", read = 0, write = 0) => ({
  model: plan.model,
  status: "completed",
  usage: usage(read, write),
  output: [message(text)],
});
const dummy = {
  revision: "injected-test",
  fixture: true,
  capNano: pairReserve * schedule.length,
  checkpoint: () => {},
};

test("each question has six pairs, three of each order, balanced by round and position", () => {
  assert.equal(schedule.length, 24);
  for (const q of plan.topics)
    for (const arm of arms) {
      assert.equal(schedule.filter((s) => s.id === q.id && s.order[0] === arm).length, 3);
    }
  for (let i = 1; i <= 6; i++) {
    const round = schedule.filter((s) => s.round === i);
    assert.equal(new Set(round.map((s) => s.id)).size, 4);
    assert.equal(round.filter((s) => s.order[0] === "off").length, 2);
  }
  for (let i = 0; i < 4; i++)
    assert.equal(schedule.filter((s, j) => j % 4 === i && s.order[0] === "on").length, 3);
});
test("bill ordinary input, cache writes, reads and output exactly once", () => {
  const r = receipt(usage(4000, 7000, 12000, 50));
  assert.equal(cost(r), 1000 * 100 + 4000 * 10 + 7000 * 125 + 50 * 500);
  assert.equal(full(r), 12000 * 100 + 50 * 500);
  assert.ok(guard(r) > cost(r));
  assert.ok(cost(receipt(usage(0, 4096))) > full(receipt(usage())));
  assert.equal(guard({ input: 100000, output: 16000 }), 20500000);
  assert.equal(pairReserve, 41000000);
  assert.equal(allowance(1, pairReserve), false);
  assert.equal(allowance(1, pairReserve + 1), true);
});
test("reject incomplete, overlapping, negative and incompatible usage", () => {
  for (const u of [
    null,
    {},
    usage(4095, 2),
    usage(-1),
    usage(1.1),
    { ...usage(), total_tokens: 0 },
    { ...usage(), input_tokens_details: { cached_tokens: 0 } },
    {
      ...usage(),
      input_tokens_details: {
        cache_write_tokens: 1,
        cached_tokens: 0,
        cache_write_tokens_details: { ttl_30m_tokens: 0, ttl_12h_tokens: 1 },
      },
    },
  ])
    assert.throws(() => receipt(u));
});
test("authorization and one-time output directory guard the live path", () => {
  for (const args of [
    [],
    ["--confirm-paid"],
    ["--budget-usd=1"],
    ["--confirm-paid", "--budget-usd=0.04"],
    ["--confirm-paid", "--budget-usd=2", "--budget-usd=1"],
    ["--confirm-paid", "--budget-usd=1", "--unknown"],
  ])
    assert.throws(() => authorize(args));
  assert.deepEqual(authorize(["--confirm-paid", "--budget-usd=1", "--use-exp-002-key"]), {
    previous: true,
    capNano: 1e9,
  });
  const path = `${mkdtempSync("build/guard-")}/capture`;
  recorder(path);
  assert.throws(() => recorder(path));
});
test("the shared HTTP adapter changes only policy, replays tool output and retains malformed text", async () => {
  const gateway = await connect(plan.catalog, true);
  const all: Obj[][] = [];
  try {
    for (const arm of arms) {
      const inputs: Obj[] = [];
      const transport = http("test-only", async (url, init) => {
        assert.equal(url, plan.endpoint);
        assert.equal(init?.redirect, "error");
        assert.equal(init?.method, "POST");
        const request = JSON.parse(String(init?.body));
        assert.equal(request.prompt_cache_options.mode, arm === "on" ? "implicit" : "explicit");
        assert.equal(request.prompt_cache_options.ttl, "30m");
        assert.equal(request.store, false);
        assert.equal(request.tools.length, 32);
        assert.equal(request.prompt_cache_key, "common");
        assert.ok(!JSON.stringify(request).includes("prompt_cache_breakpoint"));
        assert.ok(!JSON.stringify(request).includes("test-only"));
        const { prompt_cache_options: _mode, ...common } = request;
        inputs.push(common);
        if (inputs.length === 1)
          return Response.json({
            ...body(),
            output: [
              { type: "reasoning", encrypted_content: "opaque-only-in-memory" },
              {
                type: "function_call",
                call_id: "a1",
                name: "stripe__list_customers",
                arguments: '{"limit":2}',
              },
            ],
          });
        const last = request.input.at(-1);
        assert.equal(last.type, "function_call_output");
        assert.equal(last.call_id, "a1");
        assert.equal(JSON.parse(last.output).length, 2);
        assert.equal(request.input.at(-3).encrypted_content, "opaque-only-in-memory");
        return Response.json(body("not JSON", arm === "on" ? 2048 : 0));
      });
      const { log, provider } = adapter(arm, "common", transport);
      const r = await run(gateway, provider, "static", plan.topics[0].id);
      assert.equal(log.length, 2);
      assert.equal(r.error, "invalid_json");
      assert.equal(r.trace[1].assistant?.content, "not JSON");
      assert.equal(r.trace[0].actions[0].records?.length, 2);
      assert.equal(r.usage?.input, 8192);
      assert.equal(log[1].receipt?.read, arm === "on" ? 2048 : 0);
      assert.doesNotMatch(JSON.stringify({ log, r }), /opaque-only-in-memory|test-only/);
      all.push(inputs);
    }
    assert.deepEqual(all[0], all[1]);
  } finally {
    await gateway.close();
  }
});
test("stop after one checkpoint on cache exposure in Off, unavailable usage or a model mismatch", async () => {
  for (const [response, error] of [
    [body("{}", 1, 0), /cache activity/],
    [body("{}", 0, 1), /cache activity/],
    [{ ...body(), usage: null }, /Missing usage/],
    [{ ...body(), model: "unknown" }, /unexpected_model/],
    [{ ...body(), service_tier: "priority" }, /unexpected_tier/],
  ] as const) {
    let calls = 0;
    const saved: Study[] = [];
    await assert.rejects(
      sweep(dummy.revision, {
        ...dummy,
        send: async () => {
          calls++;
          return response;
        },
        checkpoint: (d) => {
          saved.push(structuredClone(d));
        },
      }),
      error,
    );
    assert.equal(calls, 1);
    assert.equal(saved.length, 2);
    assert.equal(saved[1].runs[0].trace[0].assistant?.content, "{}");
  }
});
test("no retry after a provider failure, and insufficient budget starts no requests", async () => {
  let calls = 0;
  const send = http("test-only", async () => {
    calls++;
    return new Response(null, { status: 429 });
  });
  await assert.rejects(sweep("test", { ...dummy, send, capNano: pairReserve - 1 }), /headroom/);
  assert.equal(calls, 0);
  const saved: string[] = [];
  await assert.rejects(
    sweep("test", {
      ...dummy,
      send,
      checkpoint: (d) => {
        saved.push(d.runs[0]?.error ?? "");
      },
    }),
    /Missing usage/,
  );
  assert.deepEqual(saved, ["", "provider_http_429"]);
  assert.equal(calls, 1);
});
test("both arms send the recovered incident messages back to the model and retain its original arguments", async () => {
  const args = {
    channel: "incidents",
    oldest: "2026-12-17T00:00:00.000Z",
    latest: "2026-12-20T00:00:00.000Z",
    limit: 100,
  };
  const call = {
    type: "function_call",
    call_id: "history",
    name: "slack__get_channel_history",
    arguments: JSON.stringify(args),
  };
  const outputs: unknown[] = [];
  const send: Send = async (request) => {
    const items = request.input as Obj[];
    const last = items.at(-1);
    if (last?.type !== "function_call_output") return { ...body(), output: [call] };
    outputs.push(JSON.parse(String(last.output)));
    return body();
  };
  const study = await sweep("injected-test", { ...dummy, send });
  assert.equal(study.plan.version, "v2");
  assert.equal(outputs.length, 48);
  for (const [i, r] of study.runs.entries()) {
    const action = r.trace[0].actions[0];
    assert.deepEqual(action.args, args);
    assert.equal(action.records?.length, 4);
    assert.ok(action.records?.includes("1797604320.000700"));
    assert.deepEqual(
      (outputs[i] as Obj[]).map((m) => m.ts),
      action.records,
    );
  }
});
test("control pairs have identical requests and all four checks pass without recording fake measurements", async () => {
  const d = await sweep("test");
  const s = summarize(d);
  assert.equal(s.comparison, null);
  assert.equal(s.on.observed, null);
  assert.equal(s.off.correct, 24);
  assert.equal(s.on.correct, 24);
  assert.equal(s.on.toolCalls, 90);
  assert.equal(s.off.toolCalls, 90);
  for (const r of d.runs) {
    assert.ok(r.answer && r.evaluation?.match);
    assert.ok(Object.values(r.evaluation.metrics).every((v) => v === 1));
    assert.ok(r.trace.every((t) => t.assistant && !t.request.receipt && t.elapsedMs === null));
  }
  const saved = structuredClone(d);
  saved.runs[0].trace[1].request.digest = "different";
  assert.throws(() => summarize(saved), /diverged/);
  assert.throws(() => summarize({ ...d, runs: d.runs.slice(1) }), /Incomplete/);
  assert.throws(() => summarize({ ...d, runs: d.runs.toReversed() }), /order/);
  const dir = mkdtempSync("build/test-report-");
  publish(d, dir);
  const rows = readFileSync(`${dir}/runs.csv`, "utf8").trim().split("\n");
  assert.equal(rows.length, 49);
  assert.ok(
    rows.slice(1).every((line) =>
      line
        .split(",")
        .slice(10, 16)
        .every((v) => v === ""),
    ),
  );
  assert.equal(JSON.parse(readFileSync(`${dir}/answers.json`, "utf8")).length, 48);
});

test("replay control responses via a fake paid transport and differentiate hits, writes, accuracy and cost", async () => {
  const script = await sweep("fixtures");
  const turns = script.runs.flatMap((r) => r.trace);
  let position = 0;
  const send: Send = async (req) => {
    const step = turns[position++];
    const messageIn = step.assistant;
    assert.ok(messageIn && object(req.prompt_cache_options));
    const c = messageIn.tool_calls;
    const output =
      Array.isArray(c) && c.length
        ? c.map((call) => ({ ...call, type: "function_call" }))
        : [message(messageIn.content ?? "{}")];
    const on = req.prompt_cache_options.mode === "implicit";
    return {
      ...body(),
      output,
      usage: on
        ? position % 2
          ? usage(0, 2048)
          : usage(2048, 0, 8192)
        : position % 2
          ? usage()
          : usage(0, 0, 8192),
    };
  };
  const d = await sweep("injected-test", { ...dummy, send });
  const s = summarize(d);
  assert.equal(position, 96);
  assert.equal(d.kind, "fixture");
  assert.deepEqual(summarize(JSON.parse(JSON.stringify(d))), s);
  assert.equal(s.questions.length, 4);
  assert.ok(s.questions.every((q) => q.on.correct === 6 && q.off.correct === 6));
  assert.equal(s.comparison?.onCacheEffectUsd, s.comparison?.savedUsd);
  assert.equal(s.comparison?.verdict, "lower_cost_at_equal_or_higher_accuracy");
  assert.equal(s.on.observed?.readShare, 2048 / 12288);
  assert.equal(s.on.observed?.hitRate, 0.5);
  assert.equal(s.on.observed?.write, 24 * 2048);
  assert.equal(s.on.observed?.initial.hitRate, 0);
  assert.equal(s.on.observed?.followup.hitRate, 1);
  assert.equal(s.comparison?.cheaper, 24);
  assert.equal(s.comparison?.bothCorrect, 24);
  assert.ok(s.comparison && s.comparison.guardUsd > s.comparison.totalUsd);
  assert.equal(s.comparison.savedUsd, (24 * 2048 * (90 - 25)) / 1e9);
  const changed = structuredClone(d);
  const tampered = structuredClone(d);
  tampered.runs[0].answer = {};
  assert.throws(() => summarize(tampered), /saved evidence/);
  changed.runs[0].trace[0].request.digest = "different";
  assert.throws(() => summarize(changed), /Opening requests/);
  changed.runs[0].trace[0].request.digest = "";
  changed.runs[1].trace[0].request.digest = "";
  assert.throws(() => summarize(changed), /Opening requests/);
  changed.runs[1].trace[0].request.digest = d.runs[1].trace[0].request.digest;
  for (const r of changed.runs)
    if (r.arm === "on")
      for (const t of r.trace) {
        if (t.request.receipt) t.request.receipt.read = 0;
      }
  changed.runs[0].trace[0].request.digest = d.runs[0].trace[0].request.digest;
  const miss = summarize(changed);
  assert.equal(miss.comparison?.verdict, "no_observed_reuse");
  assert.ok((miss.comparison?.savedUsd ?? 0) < 0);
  const dir = mkdtempSync("build/injected-");
  publish(d, dir);
  const html = readFileSync(`${dir}/index.html`, "utf8");
  assert.deepEqual(JSON.parse(html.match(/id="data">(.+?)<\/script>/s)?.[1] ?? "null"), {
    study: d,
    summary: s,
  });
});
