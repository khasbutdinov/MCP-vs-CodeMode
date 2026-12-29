import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { AgentCard, AGENT_CARD_PATH, Message, SendMessageRequest } from "@a2a-js/sdk";
import { ClientFactory, type Client as A2AClient } from "@a2a-js/sdk/client";
import { AgentEvent, DefaultRequestHandler, InMemoryTaskStore } from "@a2a-js/sdk/server";
import { agentCardHandler, jsonRpcHandler, UserBuilder } from "@a2a-js/sdk/server/express";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { Ajv } from "ajv";
import express from "express";
import { executeTool } from "../../exp-001/src/lib/tools/registry";
import {
  Failure,
  facts,
  failureCode,
  NAMESPACES,
  protocol,
  schemas,
  verifyPlan,
  type Facts,
  type Input,
  type Namespace,
  type Obj,
  type Tool,
} from "./contract";

const skills: Record<Namespace, string> = {
  github: "Inspect pull requests, code reviews, checks, commits and deployments.",
  linear: "Investigate issues, project status, team ownership, labels and comments.",
  stripe: "Investigate customer accounts, billing, refunds, invoices and subscriptions.",
  slack: "Find messages and supporting threads across channels.",
  telemetry: "Inspect error groups, usage metrics, traces, alerts and services.",
};
const ajv = new Ajv();
const validators = new Map(schemas.map((t) => [t.name, ajv.compile(t.inputSchema)]));
const identity = { name: "exp-002", version: "1.0.0" };
type Worker = (input: Input) => Promise<Facts>;
export type Wire = { method: string; status?: number; version?: string };
export type Network = Awaited<ReturnType<typeof startNetwork>>;
const ms = (start: number) => +(performance.now() - start).toFixed(3);

export async function startNetwork() {
  verifyPlan();
  const app = express();
  const http = app.listen(0, "127.0.0.1");
  await once(http, "listening");
  const address = http.address();
  if (!address || typeof address === "string") throw Error("Missing loopback address");
  const host = `127.0.0.1:${address.port}`;
  const url = `http://${host}`;
  const pending = new Map<string, { ns: Namespace; run: Worker }>();
  const wires = new Map<string, Wire>();
  const discovery = { mcpMs: 0, cardsMs: 0, requests: [] as Wire[], protocol };
  const mcp = new Client(identity);
  const close = async () => {
    await mcp.close();
    http.closeAllConnections();
    http.close();
  };

  app.use((req, res, next) => {
    if (req.headers.host !== host || req.headers.origin) return void res.sendStatus(403);
    next();
  });
  app.use(express.json({ limit: "1mb" }));
  // Observe the actual request and status at the receiving HTTP socket.
  app.use((req, res, next) => {
    const rpc = req.body;
    const key = rpc?.params?._meta?.trace ?? rpc?.params?.message?.messageId;
    const wire = wires.get(key);
    if (wire) {
      wire.method = rpc.method;
      wire.version = req.get("a2a-version") ?? req.get("mcp-protocol-version");
      res.on("finish", () => {
        wire.status = res.statusCode;
      });
    } else if (
      req.method === "GET" ||
      ["initialize", "notifications/initialized", "tools/list"].includes(rpc?.method)
    ) {
      const item: Wire = { method: rpc?.method ?? req.path };
      discovery.requests.push(item);
      res.on("finish", () => {
        item.status = res.statusCode;
      });
    }
    next();
  });

  // One stateless Streamable HTTP endpoint. Each request gets a fresh transport.
  app.post("/mcp", async (req, res) => {
    const server = new Server(identity, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: schemas }));
    server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
      const args = params.arguments ?? {};
      const result = validators.get(params.name)?.(args)
        ? executeTool(params.name, args)
        : { ok: false as const, error: "Invalid tool or arguments" };
      return {
        content: [{ type: "text" as const, text: JSON.stringify(result.ok ? result.data : result.error) }],
        isError: !result.ok,
      };
    });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.once("close", () => {
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  for (const ns of NAMESPACES) {
    const card = AgentCard.fromJSON({
      name: ns,
      description: skills[ns],
      version: identity.version,
      capabilities: {},
      supportedInterfaces: [
        { url: `${url}/${ns}/rpc`, protocolBinding: "JSONRPC", protocolVersion: protocol.a2a },
      ],
      defaultInputModes: ["application/json"],
      defaultOutputModes: ["application/json"],
      skills: [{ id: ns, name: ns, description: skills[ns], tags: [ns] }],
    });
    const handler = new DefaultRequestHandler(card, new InMemoryTaskStore(), {
      async execute(ctx, bus) {
        // A one-use dispatch ID links the worker to its team's meter. The task
        // and all evidence travel as structured A2A message parts over HTTP.
        const { messageId, parts } = ctx.userMessage;
        const job = pending.get(messageId);
        pending.delete(messageId);
        const content = parts[0]?.content;
        let data: Facts | { error: string };
        try {
          if (!job || job.ns !== ns || content?.$case !== "data") throw new Failure("invalid_delegation");
          data = await job.run(content.value);
        } catch (e) {
          data = { error: failureCode(e) };
        }
        bus.publish(
          AgentEvent.message(
            Message.fromJSON({
              messageId: randomUUID(),
              contextId: ctx.contextId,
              role: "ROLE_AGENT",
              parts: [{ data }],
            }),
          ),
        );
        bus.finished();
      },
      async cancelTask() {
        throw new Failure("no_async_tasks");
      },
    });
    app.use(`/${ns}/${AGENT_CARD_PATH}`, agentCardHandler({ agentCardProvider: handler }));
    app.use(
      `/${ns}/rpc`,
      jsonRpcHandler({ requestHandler: handler, userBuilder: UserBuilder.noAuthentication }),
    );
  }
  try {
    const start = performance.now();
    const transport = new StreamableHTTPClientTransport(new URL(`${url}/mcp`));
    await mcp.connect(transport);
    const { tools } = await mcp.listTools();
    discovery.mcpMs = ms(start);
    if (transport.protocolVersion !== protocol.mcp || tools.length !== 32)
      throw Error("Unexpected MCP discovery");
    const clients = new Map<Namespace, A2AClient>();
    const factory = new ClientFactory();
    const cardsStart = performance.now();
    const delegates: Tool[] = await Promise.all(
      NAMESPACES.map(async (ns) => {
        const client = await factory.createFromUrl(url, `/${ns}/${AGENT_CARD_PATH}`);
        const card = await client.getAgentCard();
        if (card.supportedInterfaces[0].protocolVersion !== protocol.a2a || card.skills[0].id !== ns)
          throw Error("Unexpected A2A discovery");
        clients.set(ns, client);
        return {
          name: ns,
          description: card.skills[0].description,
          inputSchema: {
            type: "object",
            properties: { task: { type: "string", description: "Specific facts and record IDs to gather." } },
            required: ["task"],
            additionalProperties: false,
          },
        };
      }),
    );
    discovery.cardsMs = ms(cardsStart);
    return {
      close,
      discovery,
      tools,
      delegates,
      async call(name: string, args: Obj, wire: Wire, signal?: AbortSignal) {
        const trace = randomUUID();
        wires.set(trace, wire);
        try {
          const result = await mcp.callTool({ name, arguments: args, _meta: { trace } }, undefined, {
            signal,
          });
          const content = result.content as { type: string; text: string }[];
          if (result.isError) {
            // Classify locally. Never put argument values or raw server errors in a trace.
            throw new Failure(validators.get(name)?.(args) ? "tool_error" : "invalid_tool_arguments");
          }
          if (content?.[0]?.type !== "text") throw new Failure("invalid_tool_response");
          return JSON.parse(content[0].text) as unknown;
        } finally {
          wires.delete(trace);
        }
      },
      async send(ns: Namespace, input: Input, worker: Worker, wire: Wire, signal?: AbortSignal) {
        const messageId = randomUUID();
        pending.set(messageId, { ns, run: worker });
        wires.set(messageId, wire);
        try {
          const client = clients.get(ns);
          if (!client) throw new Failure("invalid_delegation");
          const reply = await client.sendMessage(
            SendMessageRequest.fromJSON({
              message: { messageId, role: "ROLE_USER", parts: [{ data: input }] },
            }),
            { signal },
          );
          const data = "parts" in reply ? reply.parts[0]?.content : undefined;
          if (data?.$case !== "data") throw new Failure("invalid_message");
          if (data.value?.error) throw new Failure(data.value.error);
          return facts(data.value);
        } finally {
          pending.delete(messageId);
          wires.delete(messageId);
        }
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}
