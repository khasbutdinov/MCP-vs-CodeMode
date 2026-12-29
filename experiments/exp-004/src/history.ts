import type { Gateway } from "../../exp-003/src/catalog";

// The frozen V2 Slack fixture uses ten decimal seconds and six fractional
// digits. Serialize bounds in that same sortable format before MCP dispatch.
function slackTimestamp(value: unknown): string | undefined {
  if (typeof value !== "string") return;
  const unix = /^(\d{1,10})(?:\.(\d{1,6}))?$/.exec(value);
  if (unix) return `${unix[1].padStart(10, "0")}.${(unix[2] ?? "").padEnd(6, "0")}`;
  const iso = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}:\d{2})$/.exec(value);
  if (!iso) return;
  const [, clock, fraction = "", zone] = iso;
  const utc = new Date(`${clock}Z`);
  if (!Number.isFinite(utc.getTime()) || utc.toISOString().slice(0, 19) !== clock) return;
  const seconds = Date.parse(clock + zone) / 1000;
  if (!Number.isInteger(seconds) || seconds < 0 || seconds >= 1e10) return;
  return `${String(seconds).padStart(10, "0")}.${fraction.padEnd(6, "0")}`;
}

export function withHistoryBounds(gateway: Gateway): Gateway {
  return {
    ...gateway,
    async call(name, args, signal) {
      if (name !== "slack.get_channel_history" || (!("oldest" in args) && !("latest" in args)))
        return gateway.call(name, args, signal);
      const normalized = { ...args };
      for (const field of ["oldest", "latest"]) {
        if (!(field in args)) continue;
        const time = slackTimestamp(args[field]);
        if (!time)
          return {
            error: true,
            data: {
              error: `Invalid ${field}. Use Unix seconds or an ISO timestamp with a time zone, up to six fractional digits.`,
            },
          };
        normalized[field] = time;
      }
      if (
        typeof normalized.oldest === "string" &&
        typeof normalized.latest === "string" &&
        normalized.oldest > normalized.latest
      )
        return { error: true, data: { error: "oldest must not be later than latest" } };
      return gateway.call(name, normalized, signal);
    },
  };
}
