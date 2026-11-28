/**
 * Foundation Structured Logger
 * Provides consistent, sanitized, and leveled console logging across the application.
 * Automatically sanitizes sensitive keys (tokens, passwords, secret keys).
 */

export type LogLevel = "debug" | "info" | "warn" | "error" | "security";

interface LogPayload {
  [key: string]: unknown;
}

const SENSITIVE_KEY_REGEX = /(password|token|secret|key|authorization|bearer|cookie)/i;

/**
 * Recursively redacts sensitive values from log objects to prevent credential leakage.
 */
export function sanitizeLogData(data: unknown, seen = new WeakSet<object>()): unknown {
  if (data === null || data === undefined) return data;
  if (typeof data === "bigint") return data.toString();
  if (typeof data !== "object") return data;

  if (seen.has(data)) {
    return "[Circular]";
  }
  seen.add(data);

  if (Array.isArray(data)) {
    return data.map((item) => sanitizeLogData(item, seen));
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
    if (SENSITIVE_KEY_REGEX.test(key)) {
      sanitized[key] = "[REDACTED]";
    } else if (typeof value === "object" && value !== null) {
      sanitized[key] = sanitizeLogData(value, seen);
    } else if (typeof value === "bigint") {
      sanitized[key] = value.toString();
    } else {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

function formatLog(level: LogLevel, message: string, payload?: LogPayload): string {
  const timestamp = new Date().toISOString();
  const base = `[${timestamp}] [${level.toUpperCase()}] ${message}`;
  if (!payload || Object.keys(payload).length === 0) {
    return base;
  }
  try {
    const cleanData = sanitizeLogData(payload);
    return `${base} ${JSON.stringify(cleanData)}`;
  } catch {
    return `${base} [Unserializable log payload]`;
  }
}

export const logger = {
  debug(message: string, payload?: LogPayload) {
    if (process.env.NODE_ENV === "development" || process.env.DEBUG === "true") {
      console.debug(formatLog("debug", message, payload));
    }
  },

  info(message: string, payload?: LogPayload) {
    console.info(formatLog("info", message, payload));
  },

  warn(message: string, payload?: LogPayload) {
    console.warn(formatLog("warn", message, payload));
  },

  error(message: string, payload?: LogPayload) {
    console.error(formatLog("error", message, payload));
  },

  security(message: string, payload?: LogPayload) {
    console.warn(formatLog("security", `[AUDIT] ${message}`, payload));
  },
};
