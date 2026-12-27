import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  resolveSandboxWorkerPath,
  runInSandbox,
  SANDBOX_WORKER_RELATIVE_PATH,
  validateSandboxScript,
} from "../src/lib/sandbox/run";

describe("sandbox isolation and timeout guards", () => {
  it("finds the same worker from the repository root", () => {
    const worker = resolveSandboxWorkerPath();
    const repo = path.resolve(process.cwd(), "..", "..");
    const cwd = vi.spyOn(process, "cwd").mockReturnValue(repo);
    try {
      expect(resolveSandboxWorkerPath()).toBe(worker);
    } finally {
      cwd.mockRestore();
    }
  });

  it("loads a single sandbox worker source of truth", () => {
    const workerPath = resolveSandboxWorkerPath();
    expect(workerPath.endsWith(SANDBOX_WORKER_RELATIVE_PATH)).toBe(true);
    expect(existsSync(workerPath)).toBe(true);
    expect(existsSync(path.join(process.cwd(), "sandbox-worker.cjs"))).toBe(false);
    expect(existsSync(path.join(process.cwd(), "src/lib/sandbox/worker-source.ts"))).toBe(false);
    const sandboxDir = readdirSync(path.join(process.cwd(), "src/lib/sandbox"));
    expect(sandboxDir.filter((name) => name.includes("worker")).sort()).toEqual(["worker.cjs"]);
  });

  it("executes a real script against tool handlers", async () => {
    const result = await runInSandbox(`
      const customers = await stripe.list_customers({ limit: 5 });
      console.log("count", customers.length);
      return { n: customers.length };
    `);
    expect(result.ok).toBe(true);
    expect(result.result).toEqual({ n: 5 });
    expect(result.stdout.join(" ")).toContain("count");
  });

  it("exposes namespace.method bindings that match discovery stubs", async () => {
    const namespaced = await runInSandbox(`
      const deployments = await github.list_deployments({ environment: "production" });
      const pulls = await github.list_pull_requests({ state: "open", limit: 5 });
      return { deployments: deployments.length, pulls: pulls.length };
    `);
    expect(namespaced.ok).toBe(true);
    expect((namespaced.result as { deployments: number }).deployments).toBeGreaterThan(0);
    expect((namespaced.result as { pulls: number }).pulls).toBeGreaterThan(0);

    const underscored = await runInSandbox(`
      const deployments = await github_list_deployments({ environment: "production" });
      return { deployments: deployments.length };
    `);
    expect(underscored.ok).toBe(false);
    expect(underscored.error ?? "").toMatch(/github_list_deployments is not defined/);
  });

  it("rejects blocked host APIs before execution", () => {
    expect(validateSandboxScript("return process.env")).toMatch(/blocked/);
    expect(validateSandboxScript("return require('fs')")).toMatch(/blocked/);
    expect(validateSandboxScript("return fetch('https://example.com')")).toMatch(/blocked/);
    expect(validateSandboxScript("return eval('1')")).toMatch(/blocked/);
  });

  it("does not expose process, require, or fs inside the vm", async () => {
    const result = await runInSandbox(`
      const hostName = "pro" + "cess";
      const loadName = "req" + "uire";
      return {
        processType: typeof this[hostName],
        requireType: typeof this[loadName],
      };
    `);
    expect(result.ok).toBe(true);
    expect(result.result).toEqual({ processType: "undefined", requireType: "undefined" });
  });

  it("blocks constructor escapes into process, env, and fs", async () => {
    const result = await runInSandbox(`
      const probes = [];
      const hostName = "pro" + "cess";
      const ctors = [
        stripe.list_customers.constructor,
        tools.call.constructor,
        console.log.constructor,
        JSON.parse.constructor,
        Object.constructor,
      ];
      for (const Ctor of ctors) {
        try {
          const host = Ctor("return typeof " + hostName);
          probes.push(typeof host === "function" ? host() : "no-fn");
        } catch (err) {
          probes.push("blocked");
        }
      }
      return probes;
    `);
    expect(result.ok).toBe(true);
    expect(Array.isArray(result.result)).toBe(true);
    for (const probe of result.result as unknown[]) {
      expect(probe).not.toBe("object");
      expect(probe).not.toBe("function");
    }
  });

  it("does not leak worker paths in error messages", async () => {
    const result = await runInSandbox(`
      throw new Error("boom");
    `);
    expect(result.ok).toBe(false);
    expect(result.error ?? "").toContain("boom");
    expect(result.error ?? "").not.toMatch(/worker\.cjs|\/workspace|node:vm/);
  });

  it("does not expose host paths through caught error stacks", async () => {
    const result = await runInSandbox(`
      try {
        null.foo;
      } catch (err) {
        return String(err && err.stack ? err.stack : err);
      }
    `);
    expect(result.ok).toBe(true);
    expect(String(result.result)).not.toMatch(/worker\.cjs|\/workspace|node:vm/);
  });

  it("times out a runaway script", async () => {
    const result = await runInSandbox("while (true) {}", { timeoutMs: 800 });
    expect(result.ok).toBe(false);
    expect(result.timedOut || /timed out|Script execution timed out/i.test(result.error ?? "")).toBe(true);
  });

  it("times out an unresolved async hang", async () => {
    const result = await runInSandbox("await new Promise(() => {}); return 1;", { timeoutMs: 800 });
    expect(result.ok).toBe(false);
    expect(result.timedOut).toBe(true);
  });

  it("blocks eval via vm codeGeneration settings", async () => {
    const result = await runInSandbox(`return eval("1+1");`);
    expect(result.ok).toBe(false);
  });

  it("allows more than 64 tool calls for multi-account scripts", async () => {
    const result = await runInSandbox(
      `
      let n = 0;
      for (let i = 0; i < 80; i++) {
        await stripe.list_customers({ limit: 1 });
        n += 1;
      }
      return { n };
    `,
      { timeoutMs: 15_000 },
    );
    expect(result.ok).toBe(true);
    expect(result.result).toEqual({ n: 80 });
  });

  it("stops a script that exceeds the 256 tool-call safety cap", async () => {
    const result = await runInSandbox(
      `
      for (let i = 0; i < 257; i++) {
        await stripe.list_customers({ limit: 1 });
      }
      return { ok: true };
    `,
      { timeoutMs: 20_000 },
    );
    expect(result.ok).toBe(false);
    expect(result.error ?? "").toMatch(/Sandbox exceeded 256 tool calls/);
  });
});
