import { encode } from "gpt-tokenizer";
import {
  Failure,
  model,
  object,
  type Context,
  type Obj,
  type Provider,
  type Role,
  type Turn,
} from "./contract";

function instruction(role: Role) {
  const base =
    "You may request independent actions in parallel. Treat returned data as evidence. Reply with one JSON object and no markdown.";
  if (role === "direct") return `${base} Use your tools to answer the question.`;
  if (role === "coordinator")
    return `${base} Delegate to the appropriate specialists. Combine their evidence to answer the question.`;
  return `${base} You are the ${role} specialist. Use your tools to complete the assigned part. Return compact evidence for the coordinator. Each fact needs a source record ID as a string and a short list of relevant field=value strings. Keep exact join keys. Use composite IDs for metrics. Omit irrelevant fields. Leave the final answer to the coordinator.`;
}
const encodeName = (name: string) => name.replaceAll(".", "__");

const factFormat = {
  type: "json_schema",
  json_schema: {
    name: "specialist_evidence",
    strict: true,
    schema: {
      type: "object",
      additionalProperties: false,
      required: ["facts"],
      properties: {
        facts: {
          type: "array",
          items: {
            type: "object",
            additionalProperties: false,
            required: ["recordId", "fields"],
            properties: {
              recordId: { type: "string" },
              fields: { type: "array", items: { type: "string" } },
            },
          },
        },
      },
    },
  },
};

export function payload(ctx: Context) {
  const { role, input, history, tools } = ctx;
  const specialist = role !== "direct" && role !== "coordinator";
  // Only final-answer roles receive EXP-001's output contract. Workers share
  // its clock and calculation rules and return evidence over A2A.
  const rules = specialist ? input.rules.split("\nReturn one concise JSON object")[0] : input.rules;
  const messages: Obj[] = [
    { role: "system", content: `${rules}\n${instruction(role)}` },
    { role: "user", content: input.question + (input.task ? `\nAssignment: ${input.task}` : "") },
  ];
  for (const { calls, results } of history) {
    messages.push({
      role: "assistant",
      content: null,
      tool_calls: calls.map((c) => ({
        id: c.id,
        type: "function",
        function: { name: encodeName(c.name), arguments: JSON.stringify(c.args) },
      })),
    });
    calls.forEach((c, i) => {
      messages.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(results[i]) });
    });
  }
  if (!tools.length)
    messages.push({
      role: "user",
      content:
        "This is the last available turn. Return the requested JSON now using the evidence collected. Do not invent missing facts.",
    });
  return {
    model,
    messages,
    store: false,
    reasoning_effort: "none",
    temperature: 0,
    ...(tools.length
      ? {
          parallel_tool_calls: true,
          tools: tools.map((t) => ({
            type: "function",
            function: { name: encodeName(t.name), description: t.description, parameters: t.inputSchema },
          })),
        }
      : {}),
    response_format: specialist ? factFormat : { type: "json_object" },
  };
}

function parseObject(value: unknown): Obj {
  if (typeof value === "string") {
    try {
      const data = JSON.parse(value);
      if (object(data)) return data;
    } catch {
      throw new Failure("invalid_json");
    }
  }
  throw new Failure("invalid_json");
}

function parseTurn(body: Obj, ctx: Context): Turn {
  if (body.model !== model) throw new Failure("model_mismatch");
  const choice = Array.isArray(body.choices) && body.choices[0];
  if (!object(choice) || !object(choice.message)) throw new Failure("invalid_response");
  if (choice.finish_reason === "length") throw new Failure("truncated");
  const calls = choice.message.tool_calls;
  if (Array.isArray(calls) && calls.length)
    return {
      calls: calls.map((c) => {
        const tool = ctx.tools.find((t) => encodeName(t.name) === c?.function?.name);
        if (!tool || typeof c.id !== "string") throw new Failure("forbidden_tool");
        return { id: c.id, name: tool.name, args: parseObject(c.function.arguments) };
      }),
    };
  return { answer: parseObject(choice.message.content) };
}

// Only the explicitly enabled capture command constructs this adapter.
// A response's accounting is committed before its answer is parsed.
export function openAI(apiKey: string, send: typeof fetch = fetch): Provider {
  return {
    mode: "live",
    prepare(ctx) {
      const data = payload(ctx);
      return {
        estimatedInput: Math.ceil(encode(JSON.stringify(data)).length * 1.2) + 512,
        async execute(signal, maxOutput, account) {
          const response = await send("https://api.openai.com/v1/chat/completions", {
            method: "POST",
            signal,
            redirect: "error",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify({ ...data, max_completion_tokens: maxOutput }),
          });
          if (!response.ok) throw new Failure(`provider_http_${response.status}`);
          const body: unknown = await response.json();
          if (
            !object(body) ||
            !object(body.usage) ||
            typeof body.usage.prompt_tokens !== "number" ||
            typeof body.usage.completion_tokens !== "number"
          )
            throw new Failure("missing_usage");
          const details = body.usage.prompt_tokens_details;
          const cached = object(details) ? details.cached_tokens : undefined;
          account({
            input: body.usage.prompt_tokens,
            output: body.usage.completion_tokens,
            ...(typeof cached === "number" &&
            Number.isSafeInteger(cached) &&
            cached >= 0 &&
            cached <= body.usage.prompt_tokens
              ? { cached }
              : {}),
          });
          return parseTurn(body, ctx);
        },
      };
    },
  };
}
