import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { capture, capturePath } from "./capture";
import { control } from "./run";
import { publish } from "./site";
import { type Study, summarize, sweep } from "./study";

function revision() {
  try {
    const git = (...args: string[]) =>
      execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const sha = git("rev-parse", "HEAD");
    return (
      sha + (git("status", "--porcelain", "--", ".", "../exp-001/src", "../exp-002/src") ? "-dirty" : "")
    );
  } catch {
    return "archive";
  }
}
function render(data: Study, path: string) {
  const summary = summarize(data);
  mkdirSync(path, { recursive: true });
  writeFileSync(`${path}/study.json`, `${JSON.stringify(data, null, 2)}\n`);
  writeFileSync(`${path}/summary.json`, `${JSON.stringify(summary, null, 2)}\n`);
  publish(data, summary, path);
  console.table(
    summary.grid.map((r) => ({
      catalog: r.size,
      staticMatches: r.static.matches,
      dynamicMatches: r.dynamic.matches,
      staticTokens: r.static.tokens,
      dynamicTokens: r.dynamic.tokens,
      staticMedianMs: r.static.ms.toFixed(2),
      dynamicMedianMs: r.dynamic.ms.toFixed(2),
    })),
  );
  console.log(
    data.kind === "live"
      ? { thresholds: summary.thresholds, uncachedUsd: summary.uncachedUsd }
      : "Scripted check · token estimates and local time only · no provider calls.",
  );
  console.log(`${path}/index.html`);
}
const [cmd, ...args] = process.argv.slice(2);
switch (cmd) {
  case "control-v2":
    render(await sweep(control, revision(), undefined, undefined, true), "build/v2");
    break;
  case "capture-v2":
    render(await capture(args, revision(), true), "captures/v2/report");
    break;
  case "report-v2":
    render(JSON.parse(readFileSync("captures/v2/study.json", "utf8")), "captures/v2/report");
    break;
  case "demo":
  case "build":
    render(await sweep(control, revision()), "build");
    break;
  case "serve": {
    const file = readFileSync("build/index.html");
    createServer((req, res) => {
      if (req.url !== "/" || !["GET", "HEAD"].includes(req.method ?? "")) return res.writeHead(404).end();
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      res.end(file);
    }).listen(3203, "127.0.0.1", () => console.log("EXP-003 · http://127.0.0.1:3203"));
    break;
  }
  case "capture":
    render(await capture(args, revision()), `${capturePath}/report`);
    break;
  case "report":
    render(JSON.parse(readFileSync(`${capturePath}/study.json`, "utf8")), `${capturePath}/report`);
    break;
  default:
    throw Error("Use build, demo, serve, capture or report.");
}
