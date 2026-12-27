import { readFileSync, writeFileSync } from "node:fs";
import { capture, exportMain, phaseOf, profile, summarize } from "./capture";
import { verifyPlan } from "./contract";
import { schedule } from "./report";
import { mediumSummary } from "./medium-summary";
import { startNetwork } from "./network";
import { page, pilotPage, sample, serve } from "./site";

async function main() {
  verifyPlan();
  const [command, ...args] = process.argv.slice(2);
  switch (command) {
    case "demo": {
      const phase = phaseOf(args[0] ?? "pilot");
      if (args.length > 1 || phase === "main") throw Error("Use demo, demo medium or demo hard");
      const net = await startNetwork();
      try {
        const data = await sample(net, phase);
        writeFileSync(
          phase === "pilot" ? "demo.json" : `${phase}/demo.json`,
          `${JSON.stringify(data, null, 2)}\n`,
        );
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
      writeFileSync("build/hard.html", await page(JSON.parse(readFileSync("hard/demo.json", "utf8"))));
      writeFileSync("build/hard-pilot.html", await pilotPage("hard/pilot/pairs.json", "hard"));
      writeFileSync("build/hard-rerun.html", await pilotPage("hard/rerun/pairs.json", "hard"));
      writeFileSync("build/hard-40.html", await pilotPage("hard/turns-40/pairs.json", "hard"));
      writeFileSync("build/medium.html", await pilotPage("medium/pairs.json", "medium"));
      writeFileSync(
        "build/medium-demo.html",
        await page(JSON.parse(readFileSync("medium/demo.json", "utf8"))),
      );
      console.log(
        "Recorded pilots in build/pilot.html, build/medium.html, build/hard-pilot.html, build/hard-rerun.html and build/hard-40.html. Scripted replays in build/index.html, build/medium-demo.html and build/hard.html.",
      );
      break;
    case "capture":
      await capture(phaseOf(args[0]), args.slice(1));
      break;
    case "report": {
      const summary = summarize(phaseOf(args[0]), args.slice(1));
      console.log(JSON.stringify(summary, null, 2));
      if (
        summary.phase !== "main" &&
        summary.pairs === schedule(summary.phase).length &&
        !summary.unfinished.length
      ) {
        const { dir } = profile(summary.phase, args.slice(1));
        if (summary.phase === "medium") {
          const { pairs } = JSON.parse(readFileSync(`${dir}/pairs.json`, "utf8"));
          writeFileSync(`${dir}/comparison.json`, `${JSON.stringify(mediumSummary(pairs), null, 2)}\n`);
        }
        writeFileSync(`${dir}/replay.html`, await pilotPage(`${dir}/pairs.json`, summary.phase));
      }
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
