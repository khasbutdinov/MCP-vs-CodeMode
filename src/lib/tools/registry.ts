import { countTokens } from "../tokens";
import type { ToolDefinition } from "../types";
import { executeTool, executeToolOrThrow } from "./handlers";
import { TOOL_DEFINITIONS } from "./schemas";
import { formatReturnInterfaces, toolReturnTypeExpr } from "./sdk-returns";

export { executeTool, executeToolOrThrow };

export function listTools(): ToolDefinition[] {
  return TOOL_DEFINITIONS;
}

export function getTool(name: string): ToolDefinition | undefined {
  return TOOL_DEFINITIONS.find((t) => t.name === name);
}

export function mcpToolPayload(tool: ToolDefinition) {
  return {
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
  };
}

export function allMcpSchemas() {
  return TOOL_DEFINITIONS.map(mcpToolPayload);
}

export function schemaTokenCost(tool: ToolDefinition): number {
  return countTokens(mcpToolPayload(tool));
}

export function allSchemaTokenCost(): number {
  return countTokens(allMcpSchemas());
}

export function sdkMethodName(tool: ToolDefinition): string {
  const prefix = `${tool.namespace}.`;
  return tool.name.startsWith(prefix) ? tool.name.slice(prefix.length) : tool.name;
}

function stubFields(tool: ToolDefinition, indent: string): string {
  const params = tool.inputSchema.properties ?? {};
  const required = new Set(tool.inputSchema.required ?? []);
  return Object.entries(params)
    .map(([key, schema]) => {
      const optional = required.has(key) ? "" : "?";
      const tsType =
        schema.enum?.map((v) => JSON.stringify(v)).join(" | ") ??
        (schema.type === "number" ? "number" : schema.type === "boolean" ? "boolean" : "string");
      return `${indent}${key}${optional}: ${tsType};`;
    })
    .join("\n");
}

function stubMethod(tool: ToolDefinition, indent: string): string {
  const method = sdkMethodName(tool);
  const fields = stubFields(tool, `${indent}  `);
  const args = fields ? `{\n${fields}\n${indent}}` : "{}";
  const returnType = toolReturnTypeExpr(tool.name);
  return `${indent}/** ${tool.description} */\n${indent}${method}(args: ${args}): Promise<${returnType}>;`;
}

function withReturnInterfaces(tools: ToolDefinition[], body: string): string {
  const interfaces = formatReturnInterfaces(tools.map((tool) => tool.name));
  return interfaces ? `${interfaces}\n\n${body}` : body;
}

/** Per-tool stub that matches the sandbox binding: await github.list_pull_requests({...}). */
export function toSdkStub(tool: ToolDefinition): string {
  return withReturnInterfaces(
    [tool],
    [
      `/** Call as: await ${tool.name}(args) */`,
      `declare const ${tool.namespace}: {`,
      stubMethod(tool, "  "),
      `};`,
    ].join("\n"),
  );
}

/** Group discovered tools by sandbox namespace so the live prompt matches runtime bindings. */
export function formatSdkBindings(tools: ToolDefinition[]): string {
  const grouped = new Map<string, ToolDefinition[]>();
  for (const tool of tools) {
    const list = grouped.get(tool.namespace) ?? [];
    list.push(tool);
    grouped.set(tool.namespace, list);
  }
  const body = [...grouped.entries()]
    .map(([namespace, members]) => {
      const methods = members.map((tool) => stubMethod(tool, "  ")).join("\n");
      const examples = members.map((tool) => `await ${tool.name}(args)`).join(", ");
      return [`/** Call as: ${examples} */`, `declare const ${namespace}: {`, methods, `};`].join("\n");
    })
    .join("\n\n");
  return withReturnInterfaces(tools, body);
}

export const NAMESPACES = ["github", "linear", "stripe", "slack", "telemetry"] as const;
