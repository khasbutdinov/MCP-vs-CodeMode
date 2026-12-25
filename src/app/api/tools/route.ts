import { NextResponse } from "next/server";
import { discoverTools, DISCOVER_TOOLS_SCHEMA } from "@/lib/tools/discover";
import { allSchemaTokenCost, listTools, schemaTokenCost, toSdkStub } from "@/lib/tools/registry";
import { SCENARIOS } from "@/lib/scenarios/catalog";

export const runtime = "nodejs";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const query = url.searchParams.get("discover");
  if (query && query.length > 500) {
    return NextResponse.json({ error: "Discover query is too long." }, { status: 400 });
  }
  const tools = listTools().map((tool) => ({
    ...tool,
    tokens: schemaTokenCost(tool),
    stub: toSdkStub(tool),
    stubTokens: schemaTokenCost(tool),
  }));
  return NextResponse.json({
    count: tools.length,
    schemaTokens: allSchemaTokenCost(),
    discoverSchema: DISCOVER_TOOLS_SCHEMA,
    tools,
    discovered: query ? discoverTools(query, 5) : null,
    scenarios: SCENARIOS.map((s) => ({ id: s.id, discoverQuery: s.discoverQuery })),
    sampleData: true,
  });
}
