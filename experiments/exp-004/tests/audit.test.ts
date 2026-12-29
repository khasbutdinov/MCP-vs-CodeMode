import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { connect } from "../../exp-003/src/catalog";
import { fixture } from "../../exp-003/src/v2/fixtures";
import { run } from "../../exp-003/src/run";
import { adapter, http } from "../src/provider";
import type { Study } from "../src/study";
import { withHistoryBounds } from "../src/history";
import { arms, options, plan } from "../src/policy";

const archive: Study = JSON.parse(readFileSync("pilot/study.json", "utf8"));
const name = "slack.get_channel_history";
const chan = "incidents";
const clock = "1797604320.000700";
const iso = "2026-12-18T14:32:00.000700Z";

test("V2 filters inclusive Slack bounds consistently and rejects invalid ranges", async () => {
  const base = await connect(32, true);
  const fixed = withHistoryBounds(base),
    signal = AbortSignal.timeout(15000);
  const history = (oldest: string, latest: string) =>
    fixed.call(name, { channel: chan, oldest, latest }, signal);
  try {
    assert.ok(fixture.slack.every((m) => /^\d{10}\.\d{6}$/.test(m.ts)));
    const expected = fixture.slack.filter((m) => m.channel === chan && m.ts === clock);
    assert.equal(expected.length, 1);
    for (const time of [iso, clock, "2026-12-18T11:32:00.0007-03:00", "1797604320.0007"]) {
      const result = await history(time, time);
      assert.deepEqual(result, { error: false, data: expected });
    }
    assert.deepEqual((await history("1797604320", "1797604320.000699")).data, []);
    assert.deepEqual((await history("1797604320.000701", "1797604320.000701")).data, []);
    for (const bad of [
      "foo",
      "2026-02-31T11:00:00Z",
      "2026-12-18T10:00:00",
      "2026-12-18T26:00:00Z",
      "1797604320.0000001",
    ])
      assert.ok((await history(bad, clock)).error);
    assert.ok((await history("1797604321", clock)).error);
    assert.deepEqual(
      (await fixed.call(name, { channel: chan, oldest: iso, limit: 1 }, signal)).data,
      expected,
    );
  } finally {
    await base.close();
  }
});

test("the fix changes only nine historical tool results, all verified against UTC fixture times", async () => {
  const base = await connect(32, true),
    fixed = withHistoryBounds(base);
  const signal = AbortSignal.timeout(30000),
    changed: string[] = [];
  let total = 0;
  try {
    for (const r of archive.runs)
      for (const a of r.trace.flatMap((t) => t.actions)) {
        assert.ok(a.args);
        total++;
        const before = await base.call(a.name, a.args, signal);
        const args = structuredClone(a.args);
        const after = await fixed.call(a.name, args, signal);
        assert.deepEqual(args, a.args);
        const { channel, oldest, latest } = args;
        if (a.name === name && typeof oldest === "string" && typeof latest === "string") {
          const expected = fixture.slack.filter(
            (m) =>
              m.channel === channel &&
              Number(m.ts) * 1000 >= Date.parse(oldest) &&
              Number(m.ts) * 1000 <= Date.parse(latest),
          );
          assert.deepEqual(before, { data: [], error: false });
          assert.equal(expected.length, 4);
          assert.ok(expected.some((m) => m.ts === clock));
          assert.deepEqual(after, { data: expected, error: false });
        }
        if (!isDeepStrictEqual(after, before)) changed.push(`${r.pair}-${r.arm}`);
      }
  } finally {
    await base.close();
  }
  assert.equal(total, 489);
  assert.deepEqual(
    changed.sort(),
    ["6-off", "9-off", "9-on", "16-off", "16-on", "19-off", "19-on", "21-off", "21-on"].sort(),
  );
});

// Feed each saved sequence to BOTH arms. Supply the same public assistant items
// and usage totals, with zero reads/writes, so only the outgoing cache mode varies.
// The injected fetch never connects to a provider.
test("both cache settings replay every recorded decision with one send per turn and no duplicated history", async () => {
  const gateway = await connect(plan.catalog, true);
  let sends = 0,
    executions = 0;
  try {
    for (const r of archive.runs) {
      const reference: string[] = [];
      for (const arm of arms) {
        const history: string[] = [];
        let cursor = 0;
        const fake = http("unused", async (url, init) => {
          assert.equal(url, plan.endpoint);
          const raw = JSON.parse(String(init?.body));
          const { prompt_cache_options: settings, ...body } = raw;
          assert.deepEqual(settings, options[arm]);
          assert.equal(body.store, false);
          assert.equal(body.parallel_tool_calls, true);
          assert.equal(body.tools.length, 32);
          assert.equal(body.input[0].role, "developer");
          assert.equal(body.input[1].role, "user");
          assert.deepEqual(
            body.input
              .slice(2)
              .filter((item: { type: string }) => item.type === "function_call_output")
              .map((item: { call_id: string }) => item.call_id),
            history,
          );
          assert.deepEqual(
            body.input
              .slice(2)
              .filter((item: { type: string }) => item.type === "function_call")
              .map((item: { call_id: string }) => item.call_id),
            history,
          );
          assert.equal(body.input.length, 2 + history.length * 2);
          assert.ok(cursor < r.trace.length);
          if (arm === "off") reference.push(JSON.stringify(body));
          else
            assert.ok(
              JSON.stringify(body) === reference[cursor],
              "Identical decisions must produce identical request bytes",
            );
          sends++;
          const t = r.trace[cursor++],
            u = t.request.receipt,
            msg = t.assistant;
          assert.ok(u && msg && Array.isArray(msg.tool_calls));
          const output = msg.tool_calls.map((c) => ({ type: "function_call", ...c }));
          for (const c of msg.tool_calls) history.push(c.call_id);
          if (msg.content !== null)
            output.push({
              type: "message",
              role: "assistant",
              content: [{ type: "output_text", text: msg.content }],
            });
          return Response.json({
            model: t.request.model,
            status: t.request.status,
            output,
            usage: {
              input_tokens: u.input,
              output_tokens: u.output,
              input_tokens_details: { cached_tokens: 0, cache_write_tokens: 0 },
            },
          });
        });
        const { provider, log } = adapter(arm, archive.cacheKey, fake);
        const result = await run(gateway, provider, "static", r.id);
        assert.equal(result.error, r.error, `Pair ${r.pair} · ${r.arm} via ${arm}`);
        assert.equal(cursor, r.trace.length);
        assert.equal(log.length, cursor);
        assert.equal(log[0].digest, r.trace[0].request.digest);
        assert.deepEqual(result.answer, r.answer);
        assert.deepEqual(result.evaluation, r.evaluation);
        for (const [j, t] of result.trace.entries()) {
          const observed = r.trace[j];
          assert.deepEqual(t.assistant, observed.assistant);
          assert.deepEqual(
            t.actions.map(({ ms, ...a }) => a),
            observed.actions.map(({ ms, ...a }) => a),
          );
          executions += t.actions.length;
        }
      }
    }
  } finally {
    await gateway.close();
  }
  assert.equal(sends, 376);
  assert.equal(executions, 978);
});
