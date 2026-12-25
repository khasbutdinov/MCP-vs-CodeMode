import { isScenarioId } from "@/lib/scenarios/catalog";
import { runBenchmark } from "@/lib/engines/run";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import type { LiveLlmConfig, StreamEvent } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function readLiveConfig(req: Request): LiveLlmConfig | null {
  const provider = req.headers.get("x-llm-provider");
  const apiKey = req.headers.get("x-llm-key");
  if (!apiKey) return null;
  if (provider !== "openai" && provider !== "anthropic") return null;
  if (apiKey.length < 8 || apiKey.length > 256) return null;
  return { provider, apiKey };
}

export async function POST(req: Request) {
  const limited = rateLimit(`bench:${clientKey(req)}`, 20, 10 * 60_000);
  if (!limited.ok) {
    return new Response(JSON.stringify({ error: "Rate limit exceeded." }), {
      status: 429,
      headers: { "Content-Type": "application/json", "Retry-After": String(limited.retryAfterSec) },
    });
  }

  let body: { scenarioId?: string; script?: string };
  try {
    body = (await req.json()) as { scenarioId?: string; script?: string };
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body." }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  if (!body.scenarioId || !isScenarioId(body.scenarioId)) {
    return new Response(JSON.stringify({ error: "Unknown scenario." }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const live = readLiveConfig(req);
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const chains: Record<string, Promise<void>> = {
        classic: Promise.resolve(),
        codemode: Promise.resolve(),
        shared: Promise.resolve(),
      };
      const write = (event: StreamEvent) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };
      const paceMs = (event: StreamEvent) => {
        if (event.type === "tool_result" || event.type === "llm_round" || event.type === "discover") return 70;
        if (event.type === "tool_call" || event.type === "sandbox_log") return 40;
        return 20;
      };
      const emit = (event: StreamEvent) => {
        if (event.type === "run_complete" || event.type === "run_error") {
          chains.shared = Promise.all([chains.classic, chains.codemode, chains.shared]).then(() => {
            write(event);
          });
          return;
        }
        const key = "engine" in event && event.engine ? event.engine : "shared";
        chains[key] = chains[key]!.then(async () => {
          write(event);
          await new Promise((resolve) => setTimeout(resolve, paceMs(event)));
        });
      };
      try {
        await runBenchmark({
          scenarioId: body.scenarioId as typeof body.scenarioId & string,
          emit,
          live,
          script: typeof body.script === "string" ? body.script : undefined,
        });
        await Promise.all(Object.values(chains));
      } catch (err) {
        write({ type: "run_error", error: err instanceof Error ? err.message : "Benchmark failed." });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
