import { NextResponse } from "next/server";
import { runInSandbox } from "@/lib/sandbox/run";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { countTokens } from "@/lib/tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const limited = rateLimit(`sandbox:${clientKey(req)}`, 30, 10 * 60_000);
  if (!limited.ok) {
    return NextResponse.json({ error: "Rate limit exceeded." }, { status: 429, headers: { "Retry-After": String(limited.retryAfterSec) } });
  }

  let body: { script?: string };
  try {
    body = (await req.json()) as { script?: string };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const script = typeof body.script === "string" ? body.script : "";
  const result = await runInSandbox(script);
  return NextResponse.json({
    ...result,
    resultTokens: countTokens(result.result),
  });
}
