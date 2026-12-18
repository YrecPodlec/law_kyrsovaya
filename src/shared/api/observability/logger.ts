import "server-only";

export type LogLevel = "INFO" | "WARN" | "ERROR";

const REDACTED_KEYS = new Set([
  "password",
  "pass",
  "token",
  "access_token",
  "refresh_token",
  "id_token",
  "authorization",
  "cookie",
  "secret",
  "body",
  "content",
  "email_body",
]);

function sanitizeFields(fields: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (REDACTED_KEYS.has(key.toLowerCase())) {
      clean[key] = "[REDACTED]";
      continue;
    }
    if (typeof value === "string" && value.length > 300) {
      clean[key] = `${value.slice(0, 297)}...`;
      continue;
    }
    clean[key] = value;
  }
  return clean;
}

export function logEvent(
  level: LogLevel,
  event: string,
  msg: string,
  fields: Record<string, unknown> = {},
): void {
  const record = {
    ts: new Date().toISOString(),
    level,
    service: "pravo-web",
    version: process.env.APP_VERSION ?? "1.0.0",
    event,
    msg,
    ...sanitizeFields(fields),
  };
  const line = JSON.stringify(record);
  if (level === "ERROR") {
    console.error(line);
  } else if (level === "WARN") {
    console.warn(line);
  } else {
    console.log(line);
  }
}
