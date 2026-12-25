import { describe, expect, it } from "vitest";
import { runInSandbox, validateSandboxScript } from "../src/lib/sandbox/run";

describe("sandbox isolation and timeout guards", () => {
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

  it("rejects blocked host APIs before execution", () => {
    expect(validateSandboxScript("return process.env")).toMatch(/blocked/);
    expect(validateSandboxScript("return require('fs')")).toMatch(/blocked/);
    expect(validateSandboxScript("return fetch('https://example.com')")).toMatch(/blocked/);
    expect(validateSandboxScript("return eval('1')")).toMatch(/blocked/);
  });

  it("does not expose process, require, or fs inside the vm", async () => {
    const result = await runInSandbox(`
      return {
        processType: typeof process,
        requireType: typeof require,
      };
    `);
    expect(result.ok).toBe(true);
    expect(result.result).toEqual({ processType: "undefined", requireType: "undefined" });
  });

  it("times out a runaway script", async () => {
    const result = await runInSandbox("while (true) {}", { timeoutMs: 800 });
    expect(result.ok).toBe(false);
    expect(result.timedOut || /timed out|Script execution timed out/i.test(result.error ?? "")).toBe(true);
  });

  it("blocks eval via vm codeGeneration settings", async () => {
    const result = await runInSandbox(`return eval("1+1");`);
    expect(result.ok).toBe(false);
  });
});
