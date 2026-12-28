import { createHash } from "node:crypto";
import { encode } from "gpt-tokenizer";
import { type Context, type Obj, type Turn, Failure, object } from "../../exp-002/src/contract";
import { payload } from "../../exp-002/src/live";
import { control } from "../../exp-003/src/run";
import type { Message, RecordedProvider } from "../../exp-003/src/v2/provider";
import { type Arm, type Receipt, options, plan, receipt } from "./policy";

export type RequestLog = {
  mode: "explicit" | "implicit";
  digest: string;
  estimatedInput: number;
  status?: string;
  model?: string;
  receipt?: Receipt;
  messages?: { phase: string | null; text: string }[];
};
export type Send = (payload: Obj, signal: AbortSignal) => Promise<unknown>;

export function http(key: string, send: typeof fetch = fetch): Send {
  return async (body, signal) => {
    const response = await send(plan.endpoint, {
      method: "POST",
      signal,
      redirect: "error",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Failure(`provider_http_${response.status}`);
    return response.json();
  };
}

// Reuse the V2 instructions and full schema set. Keep previous Responses items
// in memory and append each ordered group of local function results once.
function request(ctx: Context, previous: Obj[], key: string) {
  const first = payload({ ...ctx, history: [] });
  const last = ctx.history.at(-1);
  if (last)
    last.calls.forEach((call, i) => {
      previous.push({
        type: "function_call_output",
        call_id: call.id,
        output: JSON.stringify(last.results[i]),
      });
    });
  const [rules, question, ...final] = first.messages;
  return {
    model: plan.model,
    store: false,
    reasoning: { effort: "none" },
    service_tier: "default",
    input: [{ ...rules, role: "developer" }, question, ...previous, ...final],
    ...(first.tools
      ? {
          tools: first.tools.map((t) => ({ type: "function", ...t.function, strict: false })),
          parallel_tool_calls: true,
        }
      : {}),
    text: { format: { type: "json_object" } },
    prompt_cache_key: key,
  };
}
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
function scripted(turn: Turn) {
  return {
    status: "completed",
    model: plan.model,
    output:
      "calls" in turn
        ? turn.calls.map((c) => ({
            type: "function_call",
            call_id: c.id,
            name: c.name.replaceAll(".", "__"),
            arguments: JSON.stringify(c.args),
          }))
        : [
            {
              type: "message",
              role: "assistant",
              content: [{ type: "output_text", text: JSON.stringify(turn.answer) }],
            },
          ],
  };
}
function assistant(output: Obj[], status: string, record: RequestLog): Message {
  const messages = output
    .filter((o) => o.type === "message" && Array.isArray(o.content))
    .map((o) => ({
      phase: typeof o.phase === "string" ? o.phase : null,
      text: (o.content as unknown[])
        .filter(object)
        .filter((c) => c.type === "output_text" && typeof c.text === "string")
        .map((c) => c.text)
        .join(""),
    }));
  if (messages.length > 1) record.messages = messages;
  const content = output.flatMap((o) =>
    o.type === "message" && Array.isArray(o.content) ? o.content.filter(object) : [],
  );
  const text = (messages.findLast((m) => m.phase === "final_answer") ?? messages.at(-1))?.text;
  const refusal = content.find((c) => c.type === "refusal")?.refusal;
  const calls = output
    .filter((o) => o.type === "function_call")
    .map(({ call_id, name, arguments: args }) => ({ call_id, name, arguments: args }));
  return {
    content: text || null,
    finish_reason: status,
    tool_calls: calls,
    refusal: typeof refusal === "string" ? refusal : null,
  };
}
function parseJSON(value: unknown) {
  if (typeof value === "string") {
    try {
      const result = JSON.parse(value);
      if (object(result)) return result;
    } catch {}
  }
  throw new Failure("invalid_json");
}
function parseTurn(message: Message): Turn {
  if (message.finish_reason !== "completed") throw new Failure("incomplete_response");
  if (message.refusal) throw new Failure("refusal");
  if (Array.isArray(message.tool_calls) && message.tool_calls.length) {
    const ids = new Set<string>();
    return {
      calls: message.tool_calls.map((c) => {
        if (
          typeof c.call_id !== "string" ||
          !c.call_id ||
          ids.has(c.call_id) ||
          typeof c.name !== "string" ||
          !c.name
        )
          throw new Failure("invalid_call");
        ids.add(c.call_id);
        return { id: c.call_id, name: c.name.replaceAll("__", "."), args: parseJSON(c.arguments) };
      }),
    };
  }
  return { answer: parseJSON(message.content) };
}

// A new adapter is constructed for every attempt. Only the provider's
// prompt cache can persist between arms. The local control never uses HTTP.
export function adapter(arm: Arm, key: string, send?: Send) {
  const log: RequestLog[] = [];
  let pending: Message | undefined;
  const previous: Obj[] = [];
  const provider: RecordedProvider = {
    mode: send ? "live" : "demo",
    takeReply() {
      const message = pending;
      pending = undefined;
      return message;
    },
    prepare(ctx) {
      const base = request(ctx, previous, key);
      const policy = options[arm];
      const serialized = JSON.stringify(base);
      const estimatedInput = encode(serialized).length;
      return {
        estimatedInput: Math.ceil(estimatedInput * 1.2) + 512,
        async execute(signal, max, account) {
          const normalized = { ...base, max_output_tokens: max };
          const request = { ...normalized, prompt_cache_options: policy };
          const record: RequestLog = {
            mode: policy.mode,
            digest: hash(JSON.stringify(normalized)),
            estimatedInput,
          };
          log.push(record);
          const data: unknown = send
            ? await send(request, signal)
            : scripted(await control.prepare(ctx).execute(signal, max, account));
          if (!object(data)) throw new Failure("invalid_response");
          const output = Array.isArray(data.output) ? data.output.filter(object) : [];
          record.status = typeof data.status === "string" ? data.status : "unknown";
          record.model = typeof data.model === "string" ? data.model : "unknown";
          pending = assistant(output, record.status, record);
          if (send) {
            const bill = receipt(data.usage);
            record.receipt = bill;
            account({ input: bill.input, output: bill.output, cached: bill.read });
            if (arm === "off" && (bill.read || bill.write)) throw new Failure("off_cache_activity");
            if (data.service_tier !== undefined && data.service_tier !== "default")
              throw new Failure("unexpected_tier");
            if (bill.output > max) throw new Failure("output_overrun");
          }
          if (
            record.model !== plan.model &&
            !new RegExp(`^${plan.model}-[0-9]{4}-[0-9]{2}-[0-9]{2}$`).test(record.model)
          )
            throw new Failure("unexpected_model");
          const result = parseTurn(pending);
          previous.push(...output);
          return result;
        },
      };
    },
  };
  return { provider, log };
}
