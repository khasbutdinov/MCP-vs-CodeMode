import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { completeAnthropic, completeOpenAI } from "../src/lib/llm/providers";

const API_KEY = "sk-test-abcdefghijklmnopqrstuvwxyz";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function requestBody(fetchMock: ReturnType<typeof vi.fn>): Record<string, unknown> {
  const init = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
  return JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
}

describe("completeOpenAI request shape and errors", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("omits parallel_tool_calls when tools is empty", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        usage: { prompt_tokens: 12, completion_tokens: 5 },
        choices: [{ message: { content: "return { ok: true };" } }],
      }),
    );

    const turn = await completeOpenAI({
      apiKey: API_KEY,
      messages: [{ role: "user", content: "write a script" }],
      tools: [],
    });

    expect(turn.text).toBe("return { ok: true };");
    const body = requestBody(fetchMock);
    expect(body).not.toHaveProperty("parallel_tool_calls");
    expect(body).not.toHaveProperty("tools");
    expect(body).not.toHaveProperty("tool_choice");
  });

  it("sends parallel_tool_calls true when tools is non-empty", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        usage: { prompt_tokens: 20, completion_tokens: 8 },
        choices: [
          {
            message: {
              content: null,
              tool_calls: [
                {
                  id: "call_1",
                  function: { name: "discover_tools", arguments: '{"query":"refunds"}' },
                },
              ],
            },
          },
        ],
      }),
    );

    const turn = await completeOpenAI({
      apiKey: API_KEY,
      messages: [{ role: "user", content: "find refund tools" }],
      tools: [{ type: "function", function: { name: "discover_tools", parameters: { type: "object" } } }],
    });

    expect(turn.toolCalls).toEqual([{ id: "call_1", name: "discover_tools", arguments: { query: "refunds" } }]);
    const body = requestBody(fetchMock);
    expect(body.parallel_tool_calls).toBe(true);
    expect(body.tool_choice).toBe("auto");
    expect(Array.isArray(body.tools)).toBe(true);
    expect((body.tools as unknown[]).length).toBe(1);
  });

  it("surfaces multi-line JSON error.message without leaking keys", async () => {
    const errorBody = `{
  "error": {
    "message": "Invalid value for 'parallel_tool_calls': 'parallel_tool_calls' is only allowed when 'tools' are specified. leaked=${API_KEY}",
    "type": "invalid_request_error",
    "param": "parallel_tool_calls",
    "code": null
  }
}`;
    fetchMock.mockImplementation(async () => jsonResponse(errorBody, 400));

    await expect(
      completeOpenAI({
        apiKey: API_KEY,
        messages: [{ role: "user", content: "write a script" }],
        tools: [],
      }),
    ).rejects.toThrow(
      "OpenAI request failed (400): Invalid value for 'parallel_tool_calls': 'parallel_tool_calls' is only allowed when 'tools' are specified. leaked=[redacted]",
    );

    try {
      await completeOpenAI({
        apiKey: API_KEY,
        messages: [{ role: "user", content: "write a script" }],
        tools: [],
      });
      throw new Error("expected completeOpenAI to fail");
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      expect(message).toContain("Invalid value for 'parallel_tool_calls'");
      expect(message).not.toContain(API_KEY);
      expect(message).not.toMatch(/request failed \(400\): \{/);
      expect(message.length).toBeLessThanOrEqual(280);
    }
  });
});

describe("completeAnthropic empty tools", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("omits tools when none are passed", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse({
        usage: { input_tokens: 9, output_tokens: 4 },
        content: [{ type: "text", text: "return { ok: true };" }],
      }),
    );

    await completeAnthropic({
      apiKey: API_KEY,
      system: "write a script",
      messages: [{ role: "user", content: "write a script" }],
      tools: [],
    });

    const body = requestBody(fetchMock);
    expect(body).not.toHaveProperty("tools");
    expect(body).not.toHaveProperty("parallel_tool_calls");
  });
});
