import { listTools } from "../tools/registry";
import { DISCOVER_TOOLS_SCHEMA } from "../tools/discover";
import { ANTHROPIC_LIVE_MODEL, OPENAI_LIVE_MODEL } from "../pricing";
import { redactSecrets } from "./config";

export type LlmToolCall = { id: string; name: string; arguments: unknown };
export type LlmTurn = {
  text: string;
  toolCalls: LlmToolCall[];
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  cacheWriteTokens: number;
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

const PROVIDER_ERROR_LIMIT = 240;

function boundProviderError(text: string): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (!collapsed) return "empty error response";
  return collapsed.length > PROVIDER_ERROR_LIMIT ? `${collapsed.slice(0, PROVIDER_ERROR_LIMIT)}…` : collapsed;
}

function extractProviderErrorMessage(text: string): string | null {
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const record = parsed as { error?: unknown; message?: unknown };
    if (record.error && typeof record.error === "object") {
      const message = (record.error as { message?: unknown }).message;
      if (typeof message === "string" && message.trim()) return message;
    }
    if (typeof record.error === "string" && record.error.trim()) return record.error;
    if (typeof record.message === "string" && record.message.trim()) return record.message;
    return null;
  } catch {
    return null;
  }
}

function formatProviderFailure(provider: "OpenAI" | "Anthropic", status: number, text: string, apiKey: string): string {
  const extracted = extractProviderErrorMessage(text) ?? text;
  return `${provider} request failed (${status}): ${boundProviderError(redactSecrets(extracted, apiKey))}`;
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
      model: OPENAI_LIVE_MODEL,
      temperature: 0,
      messages: options.messages,
      ...(options.tools.length
        ? { tools: options.tools, tool_choice: "auto", parallel_tool_calls: true }
        : {}),
    }),
    signal: requestSignal(options.signal),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(formatProviderFailure("OpenAI", res.status, text, options.apiKey));
  }
  const json = (await res.json()) as {
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      prompt_tokens_details?: { cached_tokens?: number };
    };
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
    cachedInputTokens: json.usage?.prompt_tokens_details?.cached_tokens ?? 0,
    cacheWriteTokens: 0,
  };
}

export async function completeAnthropic(options: {
  apiKey: string;
  system: string;
  messages: unknown[];
  tools: unknown[];
  signal?: AbortSignal;
}): Promise<LlmTurn> {
  const tools = options.tools.map((tool, index) =>
    index === options.tools.length - 1 && tool && typeof tool === "object"
      ? { ...(tool as Record<string, unknown>), cache_control: { type: "ephemeral" } }
      : tool,
  );
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": options.apiKey,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: ANTHROPIC_LIVE_MODEL,
      max_tokens: 4000,
      temperature: 0,
      system: [{ type: "text", text: options.system, cache_control: { type: "ephemeral" } }],
      messages: options.messages,
      ...(tools.length ? { tools } : {}),
    }),
    signal: requestSignal(options.signal),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(formatProviderFailure("Anthropic", res.status, text, options.apiKey));
  }
  const json = (await res.json()) as {
    usage?: {
      input_tokens?: number;
      output_tokens?: number;
      cache_read_input_tokens?: number;
      cache_creation_input_tokens?: number;
    };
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
  const uncached = json.usage?.input_tokens ?? 0;
  const cached = json.usage?.cache_read_input_tokens ?? 0;
  const written = json.usage?.cache_creation_input_tokens ?? 0;
  return {
    text,
    toolCalls,
    inputTokens: uncached + cached + written,
    outputTokens: json.usage?.output_tokens ?? 0,
    cachedInputTokens: cached,
    cacheWriteTokens: written,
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
