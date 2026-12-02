type LogLevel = "info" | "warn" | "error";
type LogFields = Record<string, unknown>;

const sensitiveKey = /(password|token|authorization|secret|cookie|credential)/i;

function sanitize(value: unknown, key = ""): unknown {
  if (sensitiveKey.test(key)) return "[REDACTED]";
  if (value instanceof Error) return { name: value.name, message: value.message };
  if (Array.isArray(value)) return value.map((item) => sanitize(item));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .map(([childKey, childValue]) => [childKey, sanitize(childValue, childKey)]));
  }
  if (typeof value === "bigint") return value.toString();
  return value;
}

function write(level: LogLevel, fields: LogFields): void {
  const event = {
    timestamp: new Date().toISOString(),
    level,
    service: "tdh-api",
    ...sanitize(fields) as LogFields,
  };
  process.stdout.write(`${JSON.stringify(event)}\n`);
}

export const logger = {
  info(fields: LogFields) { write("info", fields); },
  warn(fields: LogFields) { write("warn", fields); },
  error(fields: LogFields) { write("error", fields); },
};
