"use strict";

// Single source of truth for the Code Mode sandbox worker.
// node:vm is not a security boundary for untrusted public traffic.
// Keep this file as the only worker implementation; do not duplicate it.

const { parentPort } = require("node:worker_threads");
const vm = require("node:vm");

const MAX_STDOUT_LINES = 80;
const MAX_STDOUT_LINE_CHARS = 500;
const MAX_RESULT_CHARS = 100_000;
const MAX_TOOL_CALLS = 256;
const VM_TIMEOUT_MS = 2500;

let context = null;
let toolCalls = 0;

parentPort.on("message", (msg) => {
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "run") {
    runScript(String(msg.script || "")).catch((err) => {
      parentPort.postMessage({
        type: "done",
        ok: false,
        error: publicError(err),
        stdout: readStdout(),
        result: null,
      });
    });
    return;
  }
  if (msg.type === "tool_result") {
    resolveTool(msg);
  }
});

function publicError(err) {
  let message = err instanceof Error ? err.message : String(err ?? "Sandbox failed.");
  message = message.split("\n")[0] || "Sandbox failed.";
  message = message.replace(/(?:\/|[A-Za-z]:\\)[^\s:]+/g, "[path]");
  if (message.length > 240) message = `${message.slice(0, 240)}…`;
  return message;
}

function readStdout() {
  if (!context) return [];
  try {
    const raw = vm.runInContext("JSON.stringify(Array.isArray(globalThis.__stdout) ? globalThis.__stdout : [])", context);
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((line) => String(line).slice(0, MAX_STDOUT_LINE_CHARS)) : [];
  } catch {
    return [];
  }
}

function resolveTool(msg) {
  if (!context) return;
  const id = Number(msg.id);
  if (!Number.isInteger(id) || id < 1) return;
  const ok = !msg.error;
  let payload;
  try {
    payload = ok ? JSON.stringify(msg.result ?? null) : String(msg.error || "Tool failed.");
  } catch {
    payload = "Tool result was not serializable.";
  }
  if (payload.length > MAX_RESULT_CHARS) {
    payload = ok ? "null" : "Tool result was too large.";
  }
  try {
    vm.runInContext(`__resolveTool(${id}, ${ok ? "true" : "false"}, ${JSON.stringify(payload)})`, context, {
      timeout: 250,
    });
  } catch {
    // The script may have finished or replaced the resolver.
  }
}

function hostDispatch(id, name, argsJson) {
  toolCalls += 1;
  if (toolCalls > MAX_TOOL_CALLS) {
    resolveTool({ id, error: `Sandbox exceeded ${MAX_TOOL_CALLS} tool calls.` });
    return;
  }
  if (typeof name !== "string" || !/^[a-z]+\.[a-z0-9_]+$/.test(name)) {
    resolveTool({ id, error: "Unknown tool." });
    return;
  }
  let args = {};
  try {
    const parsed = JSON.parse(String(argsJson || "{}"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) args = parsed;
  } catch {
    args = {};
  }
  parentPort.postMessage({ type: "tool", id, name, args });
}

function bootstrapContext() {
  const ctx = vm.createContext(Object.create(null), {
    name: "code-mode-sandbox",
    codeGeneration: { strings: false, wasm: false },
  });

  ctx.__dispatch = hostDispatch;
  vm.runInContext(
    `"use strict";
(() => {
  const dispatch = globalThis.__dispatch;
  delete globalThis.__dispatch;
  try { delete globalThis.WebAssembly; } catch {}
  try { globalThis.WebAssembly = undefined; } catch {}
  Error.prepareStackTrace = (error) => String(error && error.name ? error.name : "Error") + ": " + String(error && error.message ? error.message : "Sandbox error");
  TypeError.prepareStackTrace = Error.prepareStackTrace;
  RangeError.prepareStackTrace = Error.prepareStackTrace;

  const pending = new Map();
  let nextId = 1;
  const stdout = [];
  let stdoutChars = 0;
  globalThis.__stdout = stdout;

  function pushLog(parts) {
    if (stdout.length >= ${MAX_STDOUT_LINES}) return;
    const line = parts.map((part) => (typeof part === "string" ? part : safeJson(part))).join(" ").slice(0, ${MAX_STDOUT_LINE_CHARS});
    stdoutChars += line.length;
    if (stdoutChars > 16000) return;
    stdout.push(line);
  }

  function safeJson(value) {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }

  globalThis.console = {
    log: (...parts) => pushLog(parts),
    info: (...parts) => pushLog(parts),
    warn: (...parts) => pushLog(parts),
    error: (...parts) => pushLog(parts),
  };

  globalThis.__resolveTool = (id, ok, payload) => {
    const waiter = pending.get(id);
    if (!waiter) return;
    pending.delete(id);
    if (ok) {
      try {
        waiter.resolve(JSON.parse(payload));
      } catch {
        waiter.reject(new Error("Tool result was not serializable."));
      }
    } else {
      waiter.reject(new Error(String(payload || "Tool failed.")));
    }
  };

  function callTool(name, args) {
    return new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      let encoded = "{}";
      try {
        encoded = JSON.stringify(args ?? {});
      } catch {
        encoded = "{}";
      }
      dispatch(id, String(name), encoded);
    });
  }

  function namespaceProxy(namespace) {
    return new Proxy(
      {},
      {
        get(_target, prop) {
          if (typeof prop !== "string") return undefined;
          return (args) => callTool(namespace + "." + prop, args);
        },
      },
    );
  }

  globalThis.github = namespaceProxy("github");
  globalThis.linear = namespaceProxy("linear");
  globalThis.stripe = namespaceProxy("stripe");
  globalThis.slack = namespaceProxy("slack");
  globalThis.telemetry = namespaceProxy("telemetry");
  globalThis.tools = {
    call: (name, args) => callTool(String(name), args),
  };
})();`,
    ctx,
    { timeout: 500 },
  );

  try {
    delete ctx.__dispatch;
  } catch {
    ctx.__dispatch = undefined;
  }
  return ctx;
}

async function runScript(script) {
  toolCalls = 0;
  context = bootstrapContext();

  const wrapped = `"use strict";\n(async () => {\n${script}\n})()`;
  const resultPromise = vm.runInContext(wrapped, context, {
    timeout: VM_TIMEOUT_MS,
    displayErrors: false,
  });

  const result = await Promise.resolve(resultPromise);
  context.__scriptResult = result === undefined ? null : result;

  let serialized;
  try {
    serialized = vm.runInContext(
      "JSON.stringify(globalThis.__scriptResult === undefined ? null : globalThis.__scriptResult)",
      context,
      { timeout: 250 },
    );
  } catch {
    throw new Error("Sandbox result is not JSON-serializable.");
  }
  if (typeof serialized !== "string") serialized = "null";
  if (serialized.length > MAX_RESULT_CHARS) {
    throw new Error("Sandbox result is too large.");
  }

  parentPort.postMessage({
    type: "done",
    ok: true,
    result: JSON.parse(serialized),
    stdout: readStdout(),
  });
}
