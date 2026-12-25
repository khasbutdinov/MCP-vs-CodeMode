import { NextResponse } from "next/server";
import { SCENARIOS } from "@/lib/scenarios/catalog";
import { CODE_MODE_SCRIPTS } from "@/lib/scenarios/scripts";

export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({
    scenarios: SCENARIOS.map((scenario) => ({
      ...scenario,
      script: CODE_MODE_SCRIPTS[scenario.id],
    })),
    sampleData: true,
  });
}
