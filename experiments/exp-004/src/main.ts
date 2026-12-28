import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { capture, folder } from "./capture";
import { type Study, sweep } from "./study";
import { publish } from "./site";

function revision() {
  try {
    const git = (...args: string[]) =>
      execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const root = git("rev-parse", "--show-prefix");
    if (!root.endsWith("experiments/exp-004/")) return "archive";
    const changes = git(
      "status",
      "--porcelain",
      "--",
      ".",
      "../exp-001/src",
      "../exp-002/src",
      "../exp-002/plan.json",
      "../exp-003/src",
    );
    return git("rev-parse", "HEAD") + (changes ? "-dirty" : "");
  } catch {
    return "archive";
  }
}
const [cmd, ...args] = process.argv.slice(2);
const pilot = cmd === "report" && args.includes("--pilot");
let study: Study;
if (cmd === "control") study = await sweep(revision());
else if (cmd === "capture") study = await capture(args, revision());
else if (cmd === "report") study = JSON.parse(readFileSync(`${pilot ? "pilot" : folder}/study.json`, "utf8"));
else throw Error("Use control, report or capture.");
const dir = cmd === "control" ? "build" : pilot ? "build/pilot" : `${folder}/report`;
const s = publish(study, dir);
console.log(
  `${study.kind} · ${s.pairs} pairs · Off ${s.off.correct}/${s.off.n} · On ${s.on.correct}/${s.on.n}`,
);
console.log(s.comparison ?? "Scripted control only. No paid requests or cache measurements.");
console.log(`${dir}/index.html`);
