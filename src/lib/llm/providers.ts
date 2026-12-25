import { listTools } from "../tools/registry";
import { DISCOVER_TOOLS_SCHEMA } from "../tools/discover";
import { redactSecrets } from "./config";

export type LlmToolCall = { id: string; name: string; arguments: unknown };
export type LlmTurn = {
  text: string;
  toolCalls: LlmToolCall[];
  inputTokens: number;
  outputTokens: number;
};

function toProviderName(name: string): string {
  return name.replaceAll(".", "_");
}

function fromProviderName(name: string): string {
  if (name === "discover_tools") return name;
  const tool = listTools().find((t) => t.name.replaceAll(".", "_") === name);
  return tool?.name ?? name.replaceAll("_", ".");
}

function requestSignal(signal?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(30_000);
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

export async function completeOpenAI(options: {
  apiKey: string;
  messages: unknown[];
  tools: unknown[];
  signal?: AbortSignal;
}): Promise<LlmTurn> {
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${options.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      temperature: 0,
      messages: options.messages,
      ...(options.tools.length ? { tools: options.tools, tool_choice: "auto" } : {}),
    }),
    signal: requestSignal(options.signal),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`OpenAI request failed (${res.status}): ${redactSecrets(text, options.apiKey).slice(0, 240)}`);
  }
  const json = (await res.json()) as {
    usage?: { prompt_tokens?: number; completion_tokens?: number };
    choices?: Array<{
      message?: {
        content?: string | null;
        tool_calls?: Array<{ id: string; function: { name: string; arguments: string } }>;
      };
    }>;
  };
  const message = json.choices?.[0]?.message;
  const toolCalls = (message?.tool_calls ?? []).map((call) => ({
    id: call.id,
    name: fromProviderName(call.function.name),
    arguments: safeParse(call.function.arguments),
  }));
  return {
    text: message?.content ?? "",
    toolCalls,
    inputTokens: json.usage?.prompt_tokens ?? 0,
    outputTokens: json.usage?.completion_tokens ?? 0,
  };
}

export async function completeAnthropic(options: {
  apiKey: string;
  system: string;
  messages: unknown[];
  tools: unknown[];
  signal?: AbortSignal;
}): Promise<LlmTurn> {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": options.apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "claude-3-5-haiku-latest",
      max_tokens: 2000,
      temperature: 0,
      system: options.system,
      messages: options.messages,
      ...(options.tools.length ? { tools: options.tools } : {}),
    }),
    signal: requestSignal(options.signal),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Anthropic request failed (${res.status}): ${redactSecrets(text, options.apiKey).slice(0, 240)}`);
  }
  const json = (await res.json()) as {
    usage?: { input_tokens?: number; output_tokens?: number };
    content?: Array<{ type: string; text?: string; id?: string; name?: string; input?: unknown }>;
  };
  const toolCalls: LlmToolCall[] = [];
  let text = "";
  for (const block of json.content ?? []) {
    if (block.type === "text" && block.text) text += block.text;
    if (block.type === "tool_use" && block.name && block.id) {
      toolCalls.push({ id: block.id, name: fromProviderName(block.name), arguments: block.input ?? {} });
    }
  }
  return {
    text,
    toolCalls,
    inputTokens: json.usage?.input_tokens ?? 0,
    outputTokens: json.usage?.output_tokens ?? 0,
  };
}

export function openaiClassicTools() {
  return listTools().map((tool) => ({
    type: "function",
    function: {
      name: toProviderName(tool.name),
      description: tool.description,
      parameters: tool.inputSchema,
    },
  }));
}

export function anthropicClassicTools() {
  return listTools().map((tool) => ({
    name: toProviderName(tool.name),
    description: tool.description,
    input_schema: tool.inputSchema,
  }));
}

export function openaiDiscoverTools() {
  return [
    {
      type: "function",
      function: {
        name: "discover_tools",
        description: DISCOVER_TOOLS_SCHEMA.description,
        parameters: DISCOVER_TOOLS_SCHEMA.inputSchema,
      },
    },
  ];
}

export function anthropicDiscoverTools() {
  return [
    {
      name: "discover_tools",
      description: DISCOVER_TOOLS_SCHEMA.description,
      input_schema: DISCOVER_TOOLS_SCHEMA.inputSchema,
    },
  ];
}

function safeParse(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}
