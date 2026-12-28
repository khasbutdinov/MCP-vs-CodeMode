import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { Ajv } from "ajv";
import { executeTool } from "../../exp-001/src/lib/tools/registry";
import { Failure, type Obj, type Tool, schemas } from "../../exp-002/src/contract";
import { correctedSchema, readV2 } from "./v2/fixtures";

export const sizes = [12, 16, 24, 32, 64, 96];
export const topK = 6;
const core = [
  "stripe.list_refunds",
  "stripe.list_customers",
  "linear.list_issues",
  "slack.search_messages",
  "github.list_pull_requests",
  "github.list_check_runs",
  "telemetry.query_errors",
  "github.list_deployments",
  "stripe.list_invoices",
  "stripe.list_subscriptions",
  "telemetry.query_metrics",
  "slack.get_thread",
  "linear.get_issue",
  "github.list_commits",
  "slack.get_channel_history",
  "stripe.get_customer",
  "linear.search_issues",
  "github.list_reviews",
  "stripe.get_invoice",
  "slack.list_users",
  "telemetry.get_error_group",
  "github.get_pull_request",
  "github.get_commit",
  "slack.list_channels",
];
const original: Tool[] = [
  ...core.flatMap((n) => schemas.filter((t) => t.name === n)),
  ...schemas.filter((t) => !core.includes(t.name)),
];

// Independent data for read-only APIs beyond the original 32. Each entity has
// its own records and two valid access paths. They contain no Acme evidence.
const extra: Tool[] = [];
const readers = new Map<string, (args: Obj) => unknown>();
const entities = {
  warehouses: ["products", "shipments", "suppliers", "orders"],
  workforce: ["employees", "offices", "benefits", "vacancies"],
  outreach: ["campaigns", "newsletters", "audiences", "surveys"],
  procurement: ["contracts", "vendors", "bids", "requisitions"],
  travel: ["itineraries", "flights", "reservations", "expenses"],
  directory: ["groups", "devices", "workspaces", "roles"],
  learning: ["courses", "lessons", "enrollments", "certificates"],
  facilities: ["rooms", "bookings", "inspections", "repairs"],
};
for (const [domain, resources] of Object.entries(entities)) {
  for (const resource of resources) {
    const records = Array.from({ length: 6 }, (_, i) => ({
      id: `${domain}-${resource}-${i + 1}`,
      name: `${resource} / ${i + 1}`,
      region: ["US", "EU", "APAC"][i % 3],
      active: i < 4,
    }));
    const list = `${domain}.list_${resource}`;
    const get = `${domain}.get_${resource.replace(/ies$/, "ys").slice(0, -1)}`;
    extra.push(
      {
        name: list,
        description: `List ${resource} in the ${domain} directory. Returns ID, name, region and active status. Filter by region or active status.`,
        inputSchema: {
          type: "object",
          properties: {
            region: { type: "string", enum: ["US", "EU", "APAC"] },
            active: { type: "boolean", description: "Filter by active status." },
          },
          additionalProperties: false,
        },
      },
      {
        name: get,
        description: `Fetch one entry from ${domain} / ${resource} by ID. Returns ID, name, region and active status.`,
        inputSchema: {
          type: "object",
          properties: { id: { type: "string", description: `Record ID returned by ${list}.` } },
          required: ["id"],
          additionalProperties: false,
        },
      },
    );
    readers.set(list, ({ region, active }) =>
      records.filter(
        (r) => (region === undefined || region === r.region) && (active === undefined || active === r.active),
      ),
    );
    readers.set(get, ({ id }) => records.find((r) => r.id === id) ?? { error: "Unknown record ID" });
  }
}
export function catalog(size: number) {
  if (!sizes.includes(size)) throw new Failure("unknown_size");
  return [...original, ...extra].slice(0, size).sort((a, b) => a.name.localeCompare(b.name, "en"));
}

export const searchTool: Tool = {
  name: "discover_tools",
  description: `Search the catalog by English keywords, such as a system, action or entity. Returns up to ${topK} matching tool names. Their full schemas become available next turn and stay available. You can search again or issue several independent searches in parallel.`,
  inputSchema: {
    type: "object",
    properties: { query: { type: "string", minLength: 1, maxLength: 256 } },
    required: ["query"],
    additionalProperties: false,
  },
};
const ignore = new Set(
  "the and for from are with who this that which what where when how has have all by tool tools".split(" "),
);
function words(value: string) {
  return new Set(
    (value.toLowerCase().match(/[a-z0-9]+/g) ?? [])
      .filter((s) => s.length > 1 && !ignore.has(s))
      .map((s) => s.replace(/ies$/, "ys").replace(/([^s])s$/, "$1")),
  );
}
// A repeatable, local retriever. It has no access to questions, arguments or solutions.
export function makeSearch(tools: Tool[]) {
  const index = tools.map((t) => ({ name: t.name, ids: words(t.name), body: words(t.description ?? "") }));
  return (query: string) => {
    const terms = [...words(query)];
    return index
      .map((t) => ({
        name: t.name,
        score: terms.reduce((sum, word) => sum + (t.ids.has(word) ? 4 : t.body.has(word) ? 1 : 0), 0),
      }))
      .filter((t) => t.score > 0)
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, "en"))
      .slice(0, topK)
      .map((t) => t.name);
  };
}

export type Gateway = Awaited<ReturnType<typeof connect>>;
export async function connect(size: number, v2 = false) {
  const tools = v2 ? catalog(size).map(correctedSchema) : catalog(size);
  const ajv = new Ajv();
  const validators = new Map(tools.map((t) => [t.name, ajv.compile(t.inputSchema)]));
  const server = new Server({ name: "exp003-tools", version: "1.0.0" }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: tools.map((t) => ({ ...t, inputSchema: { ...t.inputSchema, type: "object" as const } })),
  }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
    const { name, arguments: args = {} } = params;
    const valid = validators.get(name);
    const read = readers.get(name);
    const result = !valid?.(args)
      ? { ok: false as const, error: "Invalid tool or arguments" }
      : read
        ? { ok: true as const, data: read(args) }
        : (v2 ? readV2 : executeTool)(name, args);
    return {
      content: [{ type: "text", text: JSON.stringify(result.ok ? result.data : { error: result.error }) }],
      isError: !result.ok,
    };
  });
  const client = new Client({ name: "exp003-agent", version: "1.0.0" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  await client.connect(a);
  const listed: Tool[] = (await client.listTools()).tools;
  return {
    tools: listed,
    v2,
    search: makeSearch(listed),
    async call(name: string, args: Obj, signal: AbortSignal) {
      const reply = await client.callTool({ name, arguments: args }, undefined, { signal });
      const item = Array.isArray(reply.content) && reply.content[0];
      if (item?.type !== "text") throw new Failure("bad_mcp_response");
      return { data: JSON.parse(item.text) as unknown, error: reply.isError === true };
    },
    async close() {
      await client.close();
      await server.close();
    },
  };
}
