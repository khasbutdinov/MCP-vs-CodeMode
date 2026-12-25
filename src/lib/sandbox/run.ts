import { Worker } from "node:worker_threads";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { publicErrorMessage } from "../errors";
import { executeTool } from "../tools/handlers";
import type { SandboxRunResult } from "../types";
import { SANDBOX_WORKER_SOURCE } from "./worker-source";

const MAX_SCRIPT_CHARS = 24_000;
const DEFAULT_TIMEOUT_MS = 4_000;
const MAX_CONCURRENT_WORKERS = 4;
const MAX_STDOUT_LINES = 80;
const MAX_STDOUT_LINE_CHARS = 500;

const BLOCKED = [
  /\brequire\b/,
  /\bimport\s*\(/,
  /\beval\b/,
  /\bchild_process\b/,
  /\bWebAssembly\b/,
  /\bfetch\b/,
  /\bprocess\b/,
  /\bglobalThis\b/,
  /\bFunction\b/,
  /\bmodule\b/,
  /\bBuffer\b/,
  /\bmainModule\b/,
];

let activeWorkers = 0;

export function validateSandboxScript(script: string): string | null {
  if (typeof script !== "string" || script.trim().length === 0) return "Script is empty.";
  if (script.length > MAX_SCRIPT_CHARS) return `Script exceeds ${MAX_SCRIPT_CHARS} characters.`;
  for (const pattern of BLOCKED) {
    if (pattern.test(script)) return "Script uses a blocked API.";
  }
  return null;
}

function workerPath(): string {
  const candidates = [
    path.join(process.cwd(), "src/lib/sandbox/worker.cjs"),
    path.join(process.cwd(), "sandbox-worker.cjs"),
  ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  const dir = path.join(os.tmpdir(), "code-mode-sandbox");
  mkdirSync(dir, { recursive: true });
  const fallback = path.join(dir, "worker.cjs");
  writeFileSync(fallback, SANDBOX_WORKER_SOURCE);
  return fallback;
}

function clipStdout(lines: unknown): string[] {
  if (!Array.isArray(lines)) return [];
  return lines.slice(0, MAX_STDOUT_LINES).map((line) => String(line).slice(0, MAX_STDOUT_LINE_CHARS));
}

export async function runInSandbox(
  script: string,
  options?: { timeoutMs?: number; onLog?: (line: string) => void; signal?: AbortSignal },
): Promise<SandboxRunResult> {
  const started = Date.now();
  const invalid = validateSandboxScript(script);
  if (invalid) {
    return { ok: false, result: null, stdout: [], error: invalid, latencyMs: Date.now() - started, timedOut: false };
  }
  if (options?.signal?.aborted) {
    return { ok: false, result: null, stdout: [], error: "Sandbox aborted.", latencyMs: Date.now() - started, timedOut: false };
  }
  if (activeWorkers >= MAX_CONCURRENT_WORKERS) {
    return {
      ok: false,
      result: null,
      stdout: [],
      error: "Sandbox is busy. Retry in a moment.",
      latencyMs: Date.now() - started,
      timedOut: false,
    };
  }

  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  activeWorkers += 1;

  return await new Promise<SandboxRunResult>((resolve) => {
    const worker = new Worker(workerPath(), {
      env: {},
      execArgv: [],
      resourceLimits: {
        maxOldGenerationSizeMb: 64,
        maxYoungGenerationSizeMb: 16,
        codeRangeSizeMb: 16,
        stackSizeMb: 4,
      },
    });
    let settled = false;
    const stdout: string[] = [];

    const finish = (result: SandboxRunResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options?.signal?.removeEventListener("abort", onAbort);
      activeWorkers = Math.max(0, activeWorkers - 1);
      void worker.terminate();
      resolve(result);
    };

    const onAbort = () => {
      finish({
        ok: false,
        result: null,
        stdout,
        error: "Sandbox aborted.",
        latencyMs: Date.now() - started,
        timedOut: false,
      });
    };

    const timer = setTimeout(() => {
      finish({
        ok: false,
        result: null,
        stdout,
        error: `Sandbox timed out after ${timeoutMs}ms.`,
        latencyMs: Date.now() - started,
        timedOut: true,
      });
    }, timeoutMs);

    options?.signal?.addEventListener("abort", onAbort, { once: true });

    worker.on("message", (msg: { type: string; id?: number; name?: string; args?: unknown; ok?: boolean; result?: unknown; stdout?: string[]; error?: string }) => {
      if (msg.type === "tool" && typeof msg.id === "number" && typeof msg.name === "string") {
        const outcome = executeTool(msg.name, msg.args ?? {});
        if (!outcome.ok) {
          worker.postMessage({ type: "tool_result", id: msg.id, error: outcome.error });
        } else {
          worker.postMessage({ type: "tool_result", id: msg.id, result: outcome.data });
        }
        return;
      }
      if (msg.type === "done") {
        const lines = clipStdout(msg.stdout);
        for (const line of lines) {
          stdout.push(line);
          options?.onLog?.(line);
        }
        finish({
          ok: Boolean(msg.ok),
          result: msg.result ?? null,
          stdout,
          error: msg.error ? publicErrorMessage(msg.error, "Sandbox failed.") : undefined,
          latencyMs: Date.now() - started,
          timedOut: false,
        });
      }
    });

    worker.on("error", (err) => {
      const memory = /memory|heap|allocation/i.test(err.message);
      finish({
        ok: false,
        result: null,
        stdout,
        error: memory ? "Sandbox exceeded memory limits." : "Sandbox worker failed.",
        latencyMs: Date.now() - started,
        timedOut: false,
      });
    });

    worker.on("exit", (code) => {
      if (!settled) {
        finish({
          ok: false,
          result: null,
          stdout,
          error: code === 0 ? "Sandbox worker exited." : "Sandbox worker failed.",
          latencyMs: Date.now() - started,
          timedOut: false,
        });
      }
    });

    worker.postMessage({ type: "run", script });
  });
}
