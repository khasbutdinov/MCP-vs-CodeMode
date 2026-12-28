import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { openAI } from "../../exp-002/src/live";
import { enoughBudget, sweep, type Study } from "./study";

export function authorize(args: string[], readKey: (previous: boolean) => string | undefined) {
  const caps = args.filter((k) => k.startsWith("--budget-usd="));
  const cap = Number(caps[0]?.split("=")[1]);
  if (
    !args.includes("--confirm-paid") ||
    caps.length !== 1 ||
    !/^--budget-usd=\d+(\.\d+)?$/.test(caps[0]) ||
    !Number.isFinite(cap) ||
    !enoughBudget(0, cap) ||
    args.some((s) => !["--confirm-paid", "--use-exp-002-key", caps[0]].includes(s))
  )
    throw Error(
      "Paid capture disabled. Supply --confirm-paid and --budget-usd=<amount> covering a full pair.",
    );
  const key = readKey(args.includes("--use-exp-002-key"))?.trim();
  if (!key) throw Error("Missing OPENAI_API_KEY");
  return { key, cap };
}

function localKey(previous: boolean) {
  const file = previous ? "../exp-002/.env.local" : ".env.local";
  if (!previous && process.env.OPENAI_API_KEY) return process.env.OPENAI_API_KEY;
  if (!existsSync(file)) return;
  if (!lstatSync(file).isFile()) throw Error("Expected a regular local key file.");
  return parseEnv(readFileSync(file, "utf8")).OPENAI_API_KEY;
}
export const capturePath = "captures/pilot";
export async function capture(args: string[], revision: string) {
  const { key, cap } = authorize(args, localKey);
  mkdirSync("captures", { recursive: true, mode: 0o700 });
  mkdirSync(capturePath, { mode: 0o700 });
  const checkpoint = (study: Study) => {
    const dest = `${capturePath}/study.json`;
    writeFileSync(`${dest}.tmp`, `${JSON.stringify(study, null, 2)}\n`, { mode: 0o600 });
    renameSync(`${dest}.tmp`, dest);
  };
  return sweep(openAI(key), revision, cap, checkpoint);
}
