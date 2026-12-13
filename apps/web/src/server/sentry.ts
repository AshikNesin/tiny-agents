import { configureLogger, type LogRecord } from "@groot/core/logger";

export interface SentryClient {
  captureException(error: unknown, hint?: { extra?: Record<string, unknown> }): unknown;
  captureMessage(
    message: string,
    options?: { level?: SentryLogLevel; extra?: Record<string, unknown> },
  ): unknown;
  addBreadcrumb(breadcrumb: {
    category?: string;
    level?: SentryLogLevel;
    message?: string;
    data?: Record<string, unknown>;
  }): unknown;
}

type SentryLogLevel = "debug" | "info" | "warning" | "error";

function toError(value: unknown): Error | undefined {
  if (value instanceof Error) return value;
  if (
    value &&
    typeof value === "object" &&
    typeof (value as { message?: unknown }).message === "string"
  ) {
    const err = Object.assign(new Error((value as { message: string }).message), value);
    return err;
  }
  return undefined;
}

export function shipLogsToSentry(Sentry: SentryClient): void {
  configureLogger({
    forward: (record: LogRecord) => {
      const { level, time, msg, ...data } = record;
      const extra = { ...data, time, level };
      if (level === "error" || level === "fatal") {
        const err = toError(data.err);
        if (err) Sentry.captureException(err, { extra });
        else Sentry.captureMessage(msg, { level: "error", extra });
        return;
      }
      Sentry.addBreadcrumb({
        category: "log",
        level:
          level === "warn" ? "warning" : level === "debug" || level === "trace" ? "debug" : "info",
        message: msg,
        data,
      });
    },
  });
}
