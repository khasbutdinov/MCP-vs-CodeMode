import { readFileSync, writeFileSync } from "node:fs";
import { capture, exportMain, phaseOf, summarize } from "./capture";
import { verifyPlan } from "./contract";
import { startNetwork } from "./network";
import { page, pilotPage, sample, serve } from "./site";

async function main() {
  verifyPlan();
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case "demo": {
      const net = await startNetwork();
      try {
        const data = await sample(net);
        writeFileSync("demo.json", `${JSON.stringify(data, null, 2)}\n`);
        console.log("Scripted local HTTP fixture · no model usage");
        console.table(
          data.pairs.flatMap((p) =>
            Object.entries(p.measurements).map(([method, m]) => ({
              scenario: p.scenarioId,
              method,
              ms: m.latencyMs,
              mcp: m.mcpCalls,
              a2a: m.a2aCalls,
              match: m.match,
            })),
          ),
        );
        console.log("Discovery (ms)", data.discovery.mcpMs, "MCP /", data.discovery.cardsMs, "Agent Cards");
      } finally {
        await net.close();
      }
      break;
    }
    case "serve": {
      const net = await startNetwork();
      try {
        await serve(net);
      } catch (e) {
        await net.close();
        throw e;
      }
      break;
    }
    case "build":
      writeFileSync("build/index.html", await page(JSON.parse(readFileSync("demo.json", "utf8"))));
      writeFileSync("build/pilot.html", await pilotPage("pilot/pairs.json"));
      console.log("Recorded pilot in build/pilot.html and scripted replay in build/index.html");
      break;
    case "capture":
      await capture(phaseOf(args[0]), args.slice(1));
      break;
    case "report": {
      const summary = summarize(phaseOf(args[0]));
      console.log(JSON.stringify(summary, null, 2));
      if (summary.phase === "pilot" && summary.pairs === 4 && !summary.unfinished.length)
        writeFileSync("captures/pilot/replay.html", await pilotPage("captures/pilot/pairs.json"));
      break;
    }
    case "export":
      exportMain();
      break;
    default:
      throw Error("Choose demo, build, serve, capture, report or export");
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
