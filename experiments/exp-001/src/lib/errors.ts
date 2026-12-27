export function publicErrorMessage(err: unknown, fallback = "Request failed."): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : fallback;
  const firstLine = raw.split("\n")[0] || fallback;
  const redacted = firstLine.replace(/(?:\/|[A-Za-z]:\\)[^\s:]+/g, "[path]");
  return redacted.length > 240 ? `${redacted.slice(0, 240)}…` : redacted;
}
