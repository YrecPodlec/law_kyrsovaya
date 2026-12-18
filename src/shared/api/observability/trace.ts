import { randomUUID } from "node:crypto";

export function extractTraceId(headers: Headers): string {
  const existing = headers.get("x-request-id")?.trim();
  if (existing && /^[a-zA-Z0-9._-]{8,128}$/.test(existing)) {
    return existing;
  }
  const traceparent = headers.get("traceparent")?.trim();
  if (traceparent) {
    const parts = traceparent.split("-");
    if (parts.length >= 2 && /^[0-9a-f]{32}$/i.test(parts[1])) {
      return parts[1];
    }
  }
  return randomUUID();
}
