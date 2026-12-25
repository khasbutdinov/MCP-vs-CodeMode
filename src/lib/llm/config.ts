import type { LiveLlmConfig } from "../types";

const KEY_PATTERN = /^[\x21-\x7E]+$/;

export type LiveConfigParse =
  | { ok: true; live: LiveLlmConfig | null }
  | { ok: false; error: string };

export function parseLiveLlmHeaders(headers: Headers): LiveConfigParse {
  const rawKey = headers.get("x-llm-key");
  const provider = headers.get("x-llm-provider");
  if (!rawKey && !provider) return { ok: true, live: null };
  if (!rawKey || !provider) {
    return { ok: false, error: "Live LLM mode requires both a provider and an API key." };
  }
  if (provider !== "openai" && provider !== "anthropic") {
    return { ok: false, error: "Unknown LLM provider." };
  }
  const apiKey = rawKey.trim();
  if (apiKey.length < 16 || apiKey.length > 256 || !KEY_PATTERN.test(apiKey)) {
    return { ok: false, error: "API key is malformed." };
  }
  return { ok: true, live: { provider, apiKey } };
}

export function redactSecrets(text: string, secret?: string | null): string {
  let out = text;
  if (secret) out = out.split(secret).join("[redacted]");
  out = out.replace(/sk-[A-Za-z0-9_\-]{8,}/g, "[redacted]");
  out = out.replace(/Bearer\s+\S+/gi, "Bearer [redacted]");
  out = out.replace(/x-api-key["\s:=]+[^\s"]+/gi, "x-api-key [redacted]");
  return out;
}

export function isPlausibleApiKey(value: string): boolean {
  const apiKey = value.trim();
  return apiKey.length >= 16 && apiKey.length <= 256 && KEY_PATTERN.test(apiKey);
}
