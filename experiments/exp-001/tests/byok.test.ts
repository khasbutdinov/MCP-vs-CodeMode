import { describe, expect, it } from "vitest";
import { isPlausibleApiKey, parseLiveLlmHeaders, redactSecrets } from "../src/lib/llm/config";

describe("BYOK key hygiene", () => {
  it("accepts a well-formed provider and key", () => {
    const headers = new Headers({
      "x-llm-provider": "openai",
      "x-llm-key": "sk-test-abcdefghijklmnopqrstuvwxyz",
    });
    const parsed = parseLiveLlmHeaders(headers);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.live?.provider).toBe("openai");
      expect(parsed.live?.apiKey).toBe("sk-test-abcdefghijklmnopqrstuvwxyz");
    }
  });

  it("rejects malformed keys without echoing them", () => {
    const headers = new Headers({
      "x-llm-provider": "openai",
      "x-llm-key": "short",
    });
    const parsed = parseLiveLlmHeaders(headers);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.error).toBe("API key is malformed.");
      expect(parsed.error).not.toContain("short");
    }
    expect(isPlausibleApiKey("bad key with spaces!!!!")).toBe(false);
  });

  it("rejects a key without a provider", () => {
    const parsed = parseLiveLlmHeaders(new Headers({ "x-llm-key": "sk-test-abcdefghijklmnopqrstuvwxyz" }));
    expect(parsed.ok).toBe(false);
  });

  it("redacts secrets from provider error text", () => {
    const secret = "sk-test-abcdefghijklmnopqrstuvwxyz";
    const redacted = redactSecrets(`Authorization Bearer ${secret} failed for ${secret}`, secret);
    expect(redacted).not.toContain(secret);
    expect(redacted).toContain("[redacted]");
  });
});
