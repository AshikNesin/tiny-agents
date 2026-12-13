import { afterEach, describe, expect, it } from "vite-plus/test";
import { configureLogger, getLoggerSettings, logger } from "@groot/core/logger";
import { shipLogsToSentry, type SentryClient } from "../../../apps/web/src/server/sentry";

const original = { ...getLoggerSettings() };
afterEach(() => {
  configureLogger(original);
});

function fakeSentry() {
  const calls = {
    exceptions: [] as unknown[],
    messages: [] as { message: string; options?: Record<string, unknown> }[],
    breadcrumbs: [] as Record<string, unknown>[],
  };
  const client: SentryClient = {
    captureException: (error) => void calls.exceptions.push(error),
    captureMessage: (message, options) => void calls.messages.push({ message, options }),
    addBreadcrumb: (breadcrumb) => void calls.breadcrumbs.push(breadcrumb),
  };
  return { client, calls };
}

describe("Sentry log shipping", () => {
  it("ships error and fatal logs as Sentry errors", () => {
    const { client, calls } = fakeSentry();
    shipLogsToSentry(client);
    logger.error("boom");
    logger.fatal("fatal boom");
    expect(calls.messages.map((m) => m.message)).toEqual(["boom", "fatal boom"]);
    for (const call of calls.messages) {
      expect(call.options).toMatchObject({ level: "error" });
    }
    expect(calls.exceptions).toEqual([]);
    expect(calls.breadcrumbs).toEqual([]);
  });

  it("captures Error log data as an exception", () => {
    const { client, calls } = fakeSentry();
    shipLogsToSentry(client);
    const error = new Error("exploded");
    logger.error(error);
    expect(calls.exceptions).toHaveLength(1);
    expect(calls.exceptions[0]).toMatchObject({ message: "exploded", stack: error.stack });
    expect(calls.messages).toEqual([]);
  });

  it("ships non-error logs as breadcrumbs with a mapped level", () => {
    const { client, calls } = fakeSentry();
    shipLogsToSentry(client);
    logger.info("started");
    logger.warn("careful");
    logger.debug("detail");
    logger.trace("noise");
    expect(calls.breadcrumbs.map((b) => b.message)).toEqual([
      "started",
      "careful",
      "detail",
      "noise",
    ]);
    expect(calls.breadcrumbs.map((b) => b.level)).toEqual(["info", "warning", "debug", "debug"]);
    expect(calls.breadcrumbs.every((b) => b.category === "log")).toBe(true);
  });

  it("leaves log shipping unset when Sentry is not wired", () => {
    const { calls } = fakeSentry();
    configureLogger({ forward: undefined });
    expect(getLoggerSettings().forward).toBeUndefined();
    logger.error("boom");
    expect(calls.exceptions).toEqual([]);
    expect(calls.messages).toEqual([]);
  });
});
