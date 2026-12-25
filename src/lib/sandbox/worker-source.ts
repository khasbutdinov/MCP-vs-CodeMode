export const SANDBOX_WORKER_SOURCE = `"use strict";

const { parentPort } = require("node:worker_threads");
const vm = require("node:vm");

let nextId = 1;
const pending = new Map();

parentPort.on("message", (msg) => {
  if (!msg || typeof msg !== "object") return;
  if (msg.type === "run") {
    runScript(String(msg.script || "")).catch((err) => {
      parentPort.postMessage({
        type: "done",
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        stdout: [],
        result: null,
      });
    });
  }
  if (msg.type === "tool_result") {
    const waiter = pending.get(msg.id);
    if (!waiter) return;
    pending.delete(msg.id);
    if (msg.error) waiter.reject(new Error(msg.error));
    else waiter.resolve(msg.result);
  }
});

function callTool(name, args) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    parentPort.postMessage({ type: "tool", id, name, args: args ?? {} });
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

async function runScript(script) {
  const stdout = [];
  const sandbox = {
    github: namespaceProxy("github"),
    linear: namespaceProxy("linear"),
    stripe: namespaceProxy("stripe"),
    slack: namespaceProxy("slack"),
    telemetry: namespaceProxy("telemetry"),
    tools: {
      call: (name, args) => callTool(String(name), args),
    },
    console: {
      log: (...parts) => {
        stdout.push(parts.map((p) => (typeof p === "string" ? p : safeJson(p))).join(" "));
      },
      info: (...parts) => {
        stdout.push(parts.map((p) => (typeof p === "string" ? p : safeJson(p))).join(" "));
      },
      warn: (...parts) => {
        stdout.push(parts.map((p) => (typeof p === "string" ? p : safeJson(p))).join(" "));
      },
      error: (...parts) => {
        stdout.push(parts.map((p) => (typeof p === "string" ? p : safeJson(p))).join(" "));
      },
    },
    JSON,
    Math,
    Date,
    Array,
    Object,
    String,
    Number,
    Boolean,
    Map,
    Set,
    Promise,
    Error,
    TypeError,
    RangeError,
    parseInt,
    parseFloat,
    isFinite,
    isNaN,
    undefined,
    NaN,
    Infinity,
  };

  const context = vm.createContext(sandbox, {
    name: "code-mode-sandbox",
    codeGeneration: { strings: false, wasm: false },
  });

  const wrapped = '"use strict";\\n(async () => {\\n' + script + '\\n})()';
  const resultPromise = vm.runInContext(wrapped, context, {
    timeout: 2500,
    displayErrors: true,
  });

  const result = await Promise.resolve(resultPromise);
  parentPort.postMessage({
    type: "done",
    ok: true,
    result: cloneJson(result),
    stdout,
  });
}

function safeJson(value) {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function cloneJson(value) {
  if (value === undefined) return null;
  return JSON.parse(JSON.stringify(value));
}
`;
