import { countTokens } from "../tokens";
import type { ToolDefinition } from "../types";
import { formatSdkBindings, getTool, listTools, toSdkStub } from "./registry";

export type DiscoveredTool = {
  name: string;
  namespace: string;
  description: string;
  stub: string;
  tokens: number;
  score: number;
};

const STOP = new Set(["the", "and", "for", "with", "from", "that", "this", "into", "across", "open", "list"]);

function tokensOf(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9.]+/)
    .filter((t) => t.length > 2 && !STOP.has(t));
}

export function discoverTools(query: string, limit = 5): DiscoveredTool[] {
  const qTokens = tokensOf(query);
  const scored = listTools().map((tool) => {
    const hay = `${tool.name} ${tool.namespace} ${tool.description}`.toLowerCase();
    let score = 0;
    for (const token of qTokens) {
      if (tool.name.includes(token) || tool.namespace === token) score += 6;
      else if (hay.includes(token)) score += 2;
    }
    if (qTokens.includes(tool.namespace)) score += 4;
    return { tool, score };
  });

  scored.sort((a, b) => b.score - a.score || a.tool.name.localeCompare(b.tool.name));
  const picked = scored.filter((s) => s.score > 0).slice(0, Math.max(3, Math.min(5, limit)));
  const fallback = picked.length >= 3 ? picked : scored.slice(0, 5);

  return fallback.map(({ tool, score }) => toDiscovered(tool, score));
}

function toDiscovered(tool: ToolDefinition, score: number): DiscoveredTool {
  const stub = toSdkStub(tool);
  return {
    name: tool.name,
    namespace: tool.namespace,
    description: tool.description,
    stub,
    tokens: countTokens(stub),
    score,
  };
}

export function formatDiscoveredSdk(discovered: Array<{ name: string }>): string {
  const tools = discovered
    .map((item) => getTool(item.name))
    .filter((tool): tool is ToolDefinition => Boolean(tool));
  return formatSdkBindings(tools);
}

export const DISCOVER_TOOLS_SCHEMA = {
  name: "discover_tools",
  description: "Search the MCP catalog and return 3-5 typed SDK stubs relevant to the query, including argument types and exact return-type interfaces. Does not load the full 32-tool schema dump.",
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string", description: "Natural language description of the task." },
      limit: { type: "number", description: "Maximum tools to return, between 3 and 5." },
    },
    required: ["query"],
    additionalProperties: false,
  },
};
