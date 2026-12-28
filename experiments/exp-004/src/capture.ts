import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { allowance } from "./policy";
import { sweep, summarize, type Study } from "./study";
import { http } from "./provider";

export const folder = "captures/pilot";
export function authorize(args: string[]) {
  const budget = args.find((a) => a.startsWith("--budget-usd="))?.slice("--budget-usd=".length);
  const previous = args.includes("--use-exp-002-key");
  if (
    !args.includes("--confirm-paid") ||
    args.length !== (previous ? 3 : 2) ||
    !budget ||
    !/^\d+(\.\d{1,6})?$/.test(budget)
  )
    throw Error("Paid capture requires --confirm-paid and --budget-usd=<amount>.");
  const capNano = Math.round(Number(budget) * 1e9);
  if (!allowance(0, capNano)) throw Error("Budget cannot reserve one complete pair");
  return { capNano, previous };
}
function localKey(previous: boolean) {
  if (!previous && process.env.OPENAI_API_KEY) return process.env.OPENAI_API_KEY.trim();
  const file = previous ? "../exp-002/.env.local" : ".env.local";
  if (!existsSync(file) || !lstatSync(file).isFile()) return;
  return parseEnv(readFileSync(file, "utf8")).OPENAI_API_KEY?.trim();
}
export function recorder(dir: string) {
  mkdirSync(dir, { mode: 0o700 });
  return (data: Study) => {
    const file = `${dir}/study.json`;
    writeFileSync(`${file}.tmp`, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
  };
}
export async function capture(args: string[], revision: string) {
  const { capNano, previous } = authorize(args);
  if (existsSync(folder)) throw Error("Capture exists. The runner will not overwrite it.");
  if (!/^[0-9a-f]{40}$/.test(revision))
    throw Error("Use a clean committed source revision for paid measurements.");
  summarize(await sweep(revision));
  const key = localKey(previous);
  if (!key) throw Error("Missing API credential");
  mkdirSync("captures", { recursive: true, mode: 0o700 });
  return sweep(revision, { capNano, send: http(key), checkpoint: recorder(folder) });
}
