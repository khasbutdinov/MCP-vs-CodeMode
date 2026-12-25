import { Worker } from "node:worker_threads";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { executeTool } from "../tools/handlers";
import type { SandboxRunResult } from "../types";
import { SANDBOX_WORKER_SOURCE } from "./worker-source";

const MAX_SCRIPT_CHARS = 24_000;
const DEFAULT_TIMEOUT_MS = 4_000;

const BLOCKED = [
  /\brequire\s*\(/,
  /\bimport\s*\(/,
  /\beval\s*\(/,
  /\bchild_process\b/,
  /\bWebAssembly\b/,
  /\bfetch\s*\(/,
  /\bprocess\s*\./,
];

export function validateSandboxScript(script: string): string | null {
  if (typeof script !== "string" || script.trim().length === 0) return "Script is empty.";
  if (script.length > MAX_SCRIPT_CHARS) return `Script exceeds ${MAX_SCRIPT_CHARS} characters.`;
  for (const pattern of BLOCKED) {
    if (pattern.test(script)) return `Script uses a blocked API (${pattern}).`;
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

export async function runInSandbox(
  script: string,
  options?: { timeoutMs?: number; onLog?: (line: string) => void },
): Promise<SandboxRunResult> {
  const started = Date.now();
  const invalid = validateSandboxScript(script);
  if (invalid) {
    return { ok: false, result: null, stdout: [], error: invalid, latencyMs: Date.now() - started, timedOut: false };
  }

  const timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  return await new Promise<SandboxRunResult>((resolve) => {
    const worker = new Worker(workerPath());
    let settled = false;
    const stdout: string[] = [];

    const finish = (result: SandboxRunResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      resolve(result);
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

    worker.on("message", (msg: { type: string; id?: number; name?: string; args?: unknown; ok?: boolean; result?: unknown; stdout?: string[]; error?: string }) => {
      if (msg.type === "tool" && msg.id && msg.name) {
        const outcome = executeTool(msg.name, msg.args ?? {});
        if (!outcome.ok) {
          worker.postMessage({ type: "tool_result", id: msg.id, error: outcome.error });
        } else {
          worker.postMessage({ type: "tool_result", id: msg.id, result: outcome.data });
        }
        return;
      }
      if (msg.type === "done") {
        const lines = msg.stdout ?? [];
        for (const line of lines) {
          stdout.push(line);
          options?.onLog?.(line);
        }
        finish({
          ok: Boolean(msg.ok),
          result: msg.result ?? null,
          stdout,
          error: msg.error,
          latencyMs: Date.now() - started,
          timedOut: false,
        });
      }
    });

    worker.on("error", (err) => {
      finish({
        ok: false,
        result: null,
        stdout,
        error: err.message,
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
          error: `Sandbox worker exited with code ${code}.`,
          latencyMs: Date.now() - started,
          timedOut: false,
        });
      }
    });

    worker.postMessage({ type: "run", script });
  });
}
