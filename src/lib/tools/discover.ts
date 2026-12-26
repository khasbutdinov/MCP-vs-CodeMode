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

export const DISCOVER_MIN_LIMIT = 3;
export const DISCOVER_DEFAULT_LIMIT = 12;
export const DISCOVER_MAX_LIMIT = 12;
const MAX_PER_NAMESPACE = 5;

const STOP = new Set([
  "the",
  "and",
  "for",
  "with",
  "from",
  "that",
  "this",
  "into",
  "across",
  "open",
  "list",
  "what",
  "which",
  "still",
  "have",
  "has",
  "are",
  "was",
  "were",
  "then",
  "than",
  "them",
  "they",
  "their",
  "return",
  "identify",
  "match",
]);

function tokensOf(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9.]+/)
    .filter((t) => t.length > 2 && !STOP.has(t));
}

function variantsOf(token: string): string[] {
  const variants = new Set<string>([token]);
  if (token.endsWith("ies") && token.length > 4) variants.add(`${token.slice(0, -3)}y`);
  if (token.endsWith("s") && !token.endsWith("ss") && token.length > 3) variants.add(token.slice(0, -1));
  if (token.endsWith("ed") && token.length > 4) variants.add(token.slice(0, -2));
  if (token.endsWith("ing") && token.length > 5) variants.add(token.slice(0, -3));
  return [...variants];
}

function textHas(hay: string, token: string): boolean {
  return variantsOf(token).some((variant) => hay.includes(variant));
}

function tagMatches(tags: string[], token: string): boolean {
  const variants = variantsOf(token);
  return tags.some((tag) => variants.some((variant) => tag === variant || tag.includes(variant) || variant.includes(tag)));
}

export function clampDiscoverLimit(limit?: number): number {
  if (limit == null || !Number.isFinite(limit)) return DISCOVER_DEFAULT_LIMIT;
  return Math.max(DISCOVER_MIN_LIMIT, Math.min(DISCOVER_MAX_LIMIT, Math.floor(limit)));
}

function scoreTool(tool: ToolDefinition, qTokens: string[]): number {
  const hay = `${tool.name} ${tool.namespace} ${tool.description} ${tool.tags.join(" ")}`.toLowerCase();
  let score = 0;
  for (const token of qTokens) {
    if (variantsOf(token).some((variant) => tool.name.includes(variant) || tool.namespace === variant)) score += 6;
    else if (tagMatches(tool.tags, token)) score += 5;
    else if (textHas(hay, token)) score += 2;
  }
  if (qTokens.some((token) => variantsOf(token).includes(tool.namespace) || token === tool.namespace)) score += 4;
  return score;
}

function byScoreThenName(a: { tool: ToolDefinition; score: number }, b: { tool: ToolDefinition; score: number }): number {
  return b.score - a.score || a.tool.name.localeCompare(b.tool.name);
}

/**
 * Pick up to `limit` tools, first guaranteeing the best hit from every
 * matching namespace so one catalog cannot crowd the others out, then
 * filling remaining slots by score with a per-namespace cap.
 */
function diversify(
  scored: Array<{ tool: ToolDefinition; score: number }>,
  limit: number,
): Array<{ tool: ToolDefinition; score: number }> {
  const ranked = [...scored].sort(byScoreThenName);
  const picked: Array<{ tool: ToolDefinition; score: number }> = [];
  const pickedNames = new Set<string>();
  const perNamespace = new Map<string, number>();

  const take = (item: { tool: ToolDefinition; score: number }) => {
    if (pickedNames.has(item.tool.name) || picked.length >= limit) return;
    const used = perNamespace.get(item.tool.namespace) ?? 0;
    if (used >= MAX_PER_NAMESPACE) return;
    picked.push(item);
    pickedNames.add(item.tool.name);
    perNamespace.set(item.tool.namespace, used + 1);
  };

  const bestByNamespace = new Map<string, { tool: ToolDefinition; score: number }>();
  for (const item of ranked) {
    if (!bestByNamespace.has(item.tool.namespace)) bestByNamespace.set(item.tool.namespace, item);
  }
  const namespaceOrder = [...bestByNamespace.values()].sort(byScoreThenName);
  for (const item of namespaceOrder) take(item);
  for (const item of ranked) take(item);
  return picked.sort(byScoreThenName);
}

function relevanceFloor(topScore: number): number {
  return Math.max(6, Math.ceil(topScore * 0.25));
}

export function discoverTools(query: string, limit = DISCOVER_DEFAULT_LIMIT): DiscoveredTool[] {
  const cap = clampDiscoverLimit(limit);
  const qTokens = tokensOf(query);
  const scored = listTools().map((tool) => ({ tool, score: scoreTool(tool, qTokens) }));
  scored.sort(byScoreThenName);

  const topScore = scored[0]?.score ?? 0;
  const floor = relevanceFloor(topScore);
  const relevant = scored.filter((item) => item.score >= floor);
  const pool = relevant.length >= DISCOVER_MIN_LIMIT ? relevant : scored.filter((item) => item.score > 0);
  const usable = pool.length >= DISCOVER_MIN_LIMIT ? pool : scored;
  const picked = diversify(usable, cap);
  const fallback = picked.length >= DISCOVER_MIN_LIMIT ? picked : diversify(scored, cap);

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
  description:
    "Search the MCP catalog and return 3-12 typed SDK stubs relevant to the query, including argument types and exact return-type interfaces. Results are namespace-diversified so one catalog cannot crowd out the others. Does not load the full 32-tool schema dump.",
  inputSchema: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "Natural language description of the task, naming every data source the script will need.",
      },
      limit: { type: "number", description: "Maximum tools to return, between 3 and 12. Defaults to 12." },
    },
    required: ["query"],
    additionalProperties: false,
  },
};
