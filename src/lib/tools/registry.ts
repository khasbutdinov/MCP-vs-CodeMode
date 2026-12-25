import { countTokens } from "../tokens";
import type { ToolDefinition } from "../types";
import { executeTool, executeToolOrThrow } from "./handlers";
import { TOOL_DEFINITIONS } from "./schemas";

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

export function toSdkStub(tool: ToolDefinition): string {
  const params = tool.inputSchema.properties ?? {};
  const required = new Set(tool.inputSchema.required ?? []);
  const fields = Object.entries(params)
    .map(([key, schema]) => {
      const optional = required.has(key) ? "" : "?";
      const tsType =
        schema.enum?.map((v) => JSON.stringify(v)).join(" | ") ??
        (schema.type === "number" ? "number" : schema.type === "boolean" ? "boolean" : "string");
      return `  ${key}${optional}: ${tsType};`;
    })
    .join("\n");
  const ident = tool.name.replace(".", "_");
  return `/** ${tool.description} */\ndeclare function ${ident}(args: {\n${fields}\n}): Promise<unknown>;`;
}

export const NAMESPACES = ["github", "linear", "stripe", "slack", "telemetry"] as const;
