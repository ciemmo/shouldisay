// src/lib/logger.ts
// Structured logger for ShouldISay
// Outputs JSON-formatted log entries for easy ingestion by log aggregation systems
// Levels: debug, info, warn, error, fatal

type LogLevel = "debug" | "info" | "warn" | "error" | "fatal";

const LOG_LEVELS: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  fatal: 50,
};

const MIN_LEVEL: LogLevel =
  (process.env.LOG_LEVEL as LogLevel) ||
  (process.env.NODE_ENV === "development" ? "debug" : "info");

const isTest = process.env.NODE_ENV === "test" || process.env.VITEST === "true";

interface LogContext {
  requestId?: string;
  userId?: string;
  sessionId?: string;
  path?: string;
  method?: string;
  model?: string;
  duration?: number;
  [key: string]: unknown;
}

interface LogEntry {
  level: string;
  message: string;
  timestamp: string;
  requestId?: string;
  userId?: string;
  sessionId?: string;
  path?: string;
  method?: string;
  model?: string;
  duration?: number;
  [key: string]: unknown;
}

function shouldLog(level: LogLevel): boolean {
  return LOG_LEVELS[level] >= LOG_LEVELS[MIN_LEVEL];
}

function formatEntry(level: LogLevel, message: string, context: LogContext = {}): LogEntry {
  const entry: LogEntry = {
    level,
    message,
    timestamp: new Date().toISOString(),
    ...context,
  };
  // Remove undefined values
  for (const [key, value] of Object.entries(entry)) {
    if (value === undefined) {
      delete entry[key];
    }
  }
  return entry;
}

function writeLog(entry: LogEntry): void {
  if (isTest) return;
  // In production, could send to external service (Datadog, Logtail, etc.)
  // For now, output structured JSON to stdout
  process.stdout.write(JSON.stringify(entry) + "\n");
}

/**
 * Create a child logger with persistent context fields.
 */
export function createLogger(context: LogContext = {}) {
  return {
    debug: (message: string, ctx?: LogContext) => {
      if (shouldLog("debug")) writeLog(formatEntry("debug", message, { ...context, ...ctx }));
    },
    info: (message: string, ctx?: LogContext) => {
      if (shouldLog("info")) writeLog(formatEntry("info", message, { ...context, ...ctx }));
    },
    warn: (message: string, ctx?: LogContext) => {
      if (shouldLog("warn")) writeLog(formatEntry("warn", message, { ...context, ...ctx }));
    },
    error: (message: string, ctx?: LogContext) => {
      if (shouldLog("error")) writeLog(formatEntry("error", message, { ...context, ...ctx }));
    },
    fatal: (message: string, ctx?: LogContext) => {
      if (shouldLog("fatal")) writeLog(formatEntry("fatal", message, { ...context, ...ctx }));
    },
    child: (additionalContext: LogContext) => createLogger({ ...context, ...additionalContext }),
  };
}

// Default logger instance
export const logger = createLogger();

/**
 * Log an HTTP request with structured fields.
 */
export function logRequest(
  method: string,
  path: string,
  statusCode: number,
  duration: number,
  context: LogContext = {}
) {
  const level: LogLevel = statusCode >= 500 ? "error" : statusCode >= 400 ? "warn" : "info";
  logger[level](
    `${method} ${path} ${statusCode}`,
    {
      ...context,
      method,
      path,
      statusCode,
      duration,
      type: "http_request",
    }
  );
}

/**
 * Log an ML model inference with structured fields.
 */
export function logMLInference(
  model: string,
  duration: number,
  success: boolean,
  context: LogContext = {}
) {
  const level: LogLevel = success ? "debug" : "error";
  logger[level](
    `ML inference: ${model}`,
    {
      ...context,
      model,
      duration,
      success,
      type: "ml_inference",
    }
  );
}

/**
 * Log an error with optional Error object for stack trace.
 */
export function logError(
  error: Error | unknown,
  context: LogContext = {}
) {
  const message = error instanceof Error ? error.message : String(error);
  const ctx: LogContext = { ...context, type: "error" };
  if (error instanceof Error) {
    ctx.stack = error.stack;
  }
  logger.error(message, ctx);
}
