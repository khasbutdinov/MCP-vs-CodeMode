import { isScenarioId } from "@/lib/scenarios/catalog";
import { runBenchmark } from "@/lib/engines/run";
import { publicErrorMessage } from "@/lib/errors";
import { parseLiveLlmHeaders, redactSecrets } from "@/lib/llm/config";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { liveModeIgnoresClientScript } from "@/lib/benchmark-request";
import { validateSandboxScript } from "@/lib/sandbox/run";
import type { StreamEvent } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

  if (body.script !== undefined) {
    if (typeof body.script !== "string") {
      return new Response(JSON.stringify({ error: "Script must be a string." }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }
    const invalid = validateSandboxScript(body.script);
    if (invalid) {
      return new Response(JSON.stringify({ error: invalid }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      });
    }
  }

  const liveParse = parseLiveLlmHeaders(req.headers);
  if (!liveParse.ok) {
    return new Response(JSON.stringify({ error: liveParse.error }), {
      status: 400,
      headers: { "Content-Type": "application/json" },
    });
  }

  const live = liveParse.live;
  const script = liveModeIgnoresClientScript(Boolean(live), typeof body.script === "string" ? body.script : undefined);
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        try {
          controller.close();
        } catch {
          // The client may already have cancelled the stream.
        }
      };
      const chains: Record<string, Promise<void>> = {
        classic: Promise.resolve(),
        codemode: Promise.resolve(),
        shared: Promise.resolve(),
      };
      const write = (event: StreamEvent) => {
        if (closed || req.signal.aborted) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        } catch {
          closed = true;
        }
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
      const onAbort = () => {
        closed = true;
      };
      req.signal.addEventListener("abort", onAbort, { once: true });
      try {
        await runBenchmark({
          scenarioId: body.scenarioId as typeof body.scenarioId & string,
          emit,
          live,
          script,
          signal: req.signal,
        });
        await Promise.all(Object.values(chains));
      } catch (err) {
        const message = redactSecrets(publicErrorMessage(err, "Benchmark failed."), live?.apiKey);
        write({ type: "run_error", error: message });
      } finally {
        req.signal.removeEventListener("abort", onAbort);
        close();
      }
    },
    cancel() {
      // Client disconnected; req.signal abort stops remaining work.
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
