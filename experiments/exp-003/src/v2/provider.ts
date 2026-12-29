import { openAI } from "../../../exp-002/src/live";
import type { Provider } from "../../../exp-002/src/contract";

export type Message = {
  content: string | null;
  tool_calls?: unknown;
  refusal?: string | null;
  finish_reason?: string;
};
export type RecordedProvider = Provider & { takeReply?: () => Message | undefined };

// The sweep runs one request at a time. Keep just the assistant message,
// including malformed or truncated answer text, never the transport headers.
export function recordedOpenAI(key: string, send: typeof fetch = fetch): RecordedProvider {
  let pending: Message | undefined;
  const inner = openAI(key, async (url, init) => {
    pending = undefined;
    const response = await send(url, init);
    if (response.ok) {
      const raw = await response
        .clone()
        .json()
        .catch(() => null);
      const choice = raw?.choices?.[0],
        message = choice?.message;
      if (message)
        pending = {
          content: message.content ?? null,
          tool_calls: message.tool_calls,
          refusal: message.refusal,
          finish_reason: choice.finish_reason,
        };
    }
    return response;
  });
  return {
    ...inner,
    takeReply() {
      const reply = pending;
      pending = undefined;
      return reply;
    },
  };
}
