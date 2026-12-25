import { NextResponse } from "next/server";
import { customSandboxAllowed, runInSandbox, validateSandboxScript } from "@/lib/sandbox/run";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { countTokens } from "@/lib/tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!customSandboxAllowed()) {
    return NextResponse.json(
      {
        error:
          "Custom sandbox execution is disabled. node:vm is not a multi-tenant security boundary; set ALLOW_CUSTOM_SANDBOX=true only for a trusted demo.",
      },
      { status: 403 },
    );
  }

  const limited = rateLimit(`sandbox:${clientKey(req)}`, 30, 10 * 60_000);
  if (!limited.ok) {
    return NextResponse.json({ error: "Rate limit exceeded." }, { status: 429, headers: { "Retry-After": String(limited.retryAfterSec) } });
  }

  let body: { script?: unknown };
  try {
    body = (await req.json()) as { script?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (typeof body.script !== "string") {
    return NextResponse.json({ error: "Script must be a string." }, { status: 400 });
  }

  const invalid = validateSandboxScript(body.script);
  if (invalid) {
    return NextResponse.json({ error: invalid }, { status: 400 });
  }

  const result = await runInSandbox(body.script, { signal: req.signal });
  return NextResponse.json({
    ...result,
    resultTokens: countTokens(result.result),
  });
}
