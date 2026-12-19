import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { eq } from "drizzle-orm";
import { ExportResultCode, type ExportResult } from "@opentelemetry/core";
import type { LogRecordExporter, ReadableLogRecord } from "@opentelemetry/sdk-logs";
import {
  configureLogger,
  getLoggerSettings,
  logger,
  runWithRequestContext,
} from "@groot/core/logger";
import { app as appRoot } from "../../../../apps/web/src/server/app-root";
import { db, kv } from "../../../../apps/web/src/server/db";
import {
  applyLogExport,
  closeLogExport,
  openLogExport,
  stopLogExport,
  withBackoff,
} from "../../../../apps/web/src/server/api/observability/log-export";
import type {
  ObservabilityData,
  SaveObservabilityBody,
  TestLogResult,
} from "../../../../apps/web/src/shared/api/observability";
import { api, createTestApp, signIn } from "../../helpers";
import { useFreshTestDatabase } from "../../fixtures/test-db";
import { closedPortUrl, jsonLogs, startFakeCollector, type FakeCollector } from "./fake-collector";

const app = createTestApp();
const SECRET = "Bearer super-secret-token";
const originalLogger = { ...getLoggerSettings() };
const collectors: FakeCollector[] = [];

async function collector(): Promise<FakeCollector> {
  const started = await startFakeCollector();
  collectors.push(started);
  return started;
}

beforeEach(async () => {
  await useFreshTestDatabase();
  configureLogger({ level: "info", write: () => {} });
  await stopLogExport();
});

afterEach(async () => {
  await stopLogExport();
  configureLogger(originalLogger);
  vi.unstubAllEnvs();
  await Promise.all(collectors.splice(0).map((c) => c.close()));
});

function body(overrides: Partial<SaveObservabilityBody> = {}): SaveObservabilityBody {
  return {
    enabled: true,
    endpoint: "http://127.0.0.1:1",
    protocol: "http/json",
    serviceName: "",
    headers: null,
    ...overrides,
  };
}

async function save(token: string, overrides: Partial<SaveObservabilityBody> = {}) {
  return api<ObservabilityData>(app, "/api/v1/observability", {
    method: "PUT",
    json: body(overrides),
    token,
  });
}

async function flush(): Promise<void> {
  await appRoot().logExport?.provider.forceFlush();
}

describe("observability settings", () => {
  it("are off by default and export nothing", async () => {
    const { token } = await signIn(app);
    const got = await api<ObservabilityData>(app, "/api/v1/observability", { token });
    expect(got.status).toBe(200);
    expect(got.body.data).toEqual({
      settings: {
        enabled: false,
        endpoint: "",
        protocol: "http/protobuf",
        serviceName: "tiny-agents",
        headers: [],
      },
      environment: null,
      active: "off",
    });
    await applyLogExport();
    expect(appRoot().logExport).toBeUndefined();
  });

  it("round-trip the saved config and only ever send headers back masked", async () => {
    const collected = await collector();
    const { token } = await signIn(app);
    const saved = await save(token, {
      endpoint: collected.url,
      protocol: "http/protobuf",
      serviceName: "my-bots",
      headers: `Authorization: ${SECRET}\nX-Scope-OrgID=tenant-1`,
    });
    expect(saved.status).toBe(200);
    const got = await api<ObservabilityData>(app, "/api/v1/observability", { token });
    expect(got.body.data?.settings).toEqual({
      enabled: true,
      endpoint: collected.url,
      protocol: "http/protobuf",
      serviceName: "my-bots",
      headers: [
        { name: "Authorization", value: "••••••••" },
        { name: "X-Scope-OrgID", value: "••••••••" },
      ],
    });
    expect(got.body.data?.active).toBe("settings");
    expect(JSON.stringify(saved.body)).not.toContain("super-secret-token");
    expect(JSON.stringify(got.body)).not.toContain("super-secret-token");
    expect(JSON.stringify(got.body)).not.toContain("tenant-1");
    const row = db.select().from(kv).where(eq(kv.key, "OPTION:otelHeaders")).get();
    expect(row?.value).toBeDefined();
    expect(row?.value).not.toContain("super-secret-token");
  });

  it("keep saved headers when none are sent, and clear them when sent empty", async () => {
    const collected = await collector();
    const { token } = await signIn(app);
    await save(token, { endpoint: collected.url, headers: `Authorization: ${SECRET}` });
    const kept = await save(token, { endpoint: collected.url, serviceName: "renamed" });
    expect(kept.body.data?.settings.headers).toEqual([
      { name: "Authorization", value: "••••••••" },
    ]);
    logger.info("after rename");
    await flush();
    expect(collected.requests.at(-1)?.headers.authorization).toBe(SECRET);

    const cleared = await save(token, { endpoint: collected.url, headers: "" });
    expect(cleared.body.data?.settings.headers).toEqual([]);
    expect(db.select().from(kv).where(eq(kv.key, "OPTION:otelHeaders")).get()).toBeUndefined();
  });

  it("refuse an enabled export without a collector URL, or a malformed header", async () => {
    const { token } = await signIn(app);
    const noUrl = await save(token, { endpoint: "" });
    expect(noUrl.status).toBe(400);
    expect(noUrl.body.error?.message).toContain("http://");
    const badHeader = await save(token, { headers: "just-a-token" });
    expect(badHeader.status).toBe(400);
    expect(badHeader.body.error?.message).toContain("Header line 1");
    const got = await api<ObservabilityData>(app, "/api/v1/observability", { token });
    expect(got.body.data?.active).toBe("off");
  });
});

describe("log export", () => {
  it("ships the server's structured logs to the collector with level, attributes and request id", async () => {
    const collected = await collector();
    const { token } = await signIn(app);
    await save(token, {
      endpoint: collected.url,
      serviceName: "my-bots",
      headers: `Authorization: ${SECRET}`,
    });
    runWithRequestContext({ requestId: "req-42" }, () => {
      logger.warn({ botId: "bot-1", count: 3, nested: { a: 1 } }, "bot is slow");
    });
    logger.error({ err: new Error("exploded") }, "turn failed");
    logger.debug("below the server's level");
    await flush();

    expect(collected.requests.length).toBeGreaterThan(0);
    expect(collected.requests[0]?.path).toBe("/v1/logs");
    expect(collected.requests[0]?.headers.authorization).toBe(SECRET);
    const records = jsonLogs(collected.requests);
    const slow = records.find((r) => r.body === "bot is slow");
    expect(slow).toMatchObject({
      resource: { "service.name": "my-bots" },
      severityText: "WARN",
      severityNumber: 13,
      attributes: { botId: "bot-1", count: 3, nested: '{"a":1}', requestId: "req-42" },
    });
    const failed = records.find((r) => r.body === "turn failed");
    expect(failed).toMatchObject({
      severityText: "ERROR",
      severityNumber: 17,
      attributes: { "exception.type": "Error", "exception.message": "exploded" },
    });
    expect(records.some((r) => r.body === "below the server's level")).toBe(false);
  });

  it("sends protobuf by default", async () => {
    const collected = await collector();
    const { token } = await signIn(app);
    await save(token, { endpoint: `${collected.url}/v1/logs`, protocol: "http/protobuf" });
    logger.info("protobuf please");
    await flush();
    expect(collected.requests[0]?.path).toBe("/v1/logs");
    expect(collected.requests[0]?.headers["content-type"]).toBe("application/x-protobuf");
    expect(collected.requests[0]?.body.toString("latin1")).toContain("protobuf please");
  });

  it("moves to a new collector on save and stops exporting when turned off", async () => {
    const first = await collector();
    const second = await collector();
    const { token } = await signIn(app);
    await save(token, { endpoint: first.url });
    logger.info("to the first");
    await flush();
    const firstExporter = appRoot().logExport;

    await save(token, { endpoint: second.url });
    expect(appRoot().logExport).not.toBe(firstExporter);
    logger.info("to the second");
    await flush();
    expect(jsonLogs(first.requests).map((r) => r.body)).toContain("to the first");
    expect(jsonLogs(first.requests).map((r) => r.body)).not.toContain("to the second");
    expect(jsonLogs(second.requests).map((r) => r.body)).toContain("to the second");

    await save(token, { enabled: false, endpoint: second.url });
    expect(appRoot().logExport).toBeUndefined();
    const before = second.requests.length;
    logger.info("nobody hears this");
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(second.requests.length).toBe(before);
  });

  it("never throws into the app when the collector is down", async () => {
    const running = openLogExport(
      {
        source: "settings",
        url: `${await closedPortUrl()}/v1/logs`,
        protocol: "http/json",
        headers: {},
        serviceName: "x",
      },
      { exportTimeoutMillis: 200 },
    );
    try {
      expect(() => logger.error("collector is gone")).not.toThrow();
      await expect(running.provider.forceFlush()).resolves.toBeUndefined();
      expect(() => logger.error("still fine")).not.toThrow();
    } finally {
      await closeLogExport(running);
    }
  });
});

describe("backoff", () => {
  function failingExporter() {
    const calls: number[] = [];
    let code = ExportResultCode.FAILED;
    const exporter: LogRecordExporter = {
      export: (_logs: ReadableLogRecord[], done: (result: ExportResult) => void) => {
        calls.push(calls.length);
        done({ code, error: code === ExportResultCode.FAILED ? new Error("down") : undefined });
      },
      forceFlush: async () => {},
      shutdown: async () => {},
    };
    return { exporter, calls, recover: () => (code = ExportResultCode.SUCCESS) };
  }

  it("drops batches without calling the collector while backing off, doubling the wait", () => {
    let now = 0;
    const inner = failingExporter();
    const exporter = withBackoff(inner.exporter, () => now);
    const results: ExportResultCode[] = [];
    const send = () => exporter.export([], (result) => results.push(result.code));

    send();
    expect(inner.calls).toHaveLength(1);
    now = 999;
    send();
    expect(inner.calls).toHaveLength(1);
    now = 1000;
    send();
    expect(inner.calls).toHaveLength(2);
    now = 2999;
    send();
    expect(inner.calls).toHaveLength(2);
    now = 3000;
    inner.recover();
    send();
    now = 3001;
    send();
    expect(inner.calls).toHaveLength(4);
    expect(results).toEqual([
      ExportResultCode.FAILED,
      ExportResultCode.FAILED,
      ExportResultCode.FAILED,
      ExportResultCode.FAILED,
      ExportResultCode.SUCCESS,
      ExportResultCode.SUCCESS,
    ]);
  });
});

describe("send test log", () => {
  async function test(token: string, overrides: Partial<SaveObservabilityBody> = {}) {
    return api<TestLogResult>(app, "/api/v1/observability/test", {
      method: "POST",
      json: body(overrides),
      token,
    });
  }

  it("sends one log with the unsaved form and reports success", async () => {
    const collected = await collector();
    const { token } = await signIn(app);
    const result = await test(token, {
      endpoint: collected.url,
      headers: `Authorization: ${SECRET}`,
    });
    expect(result.body.data).toEqual({
      ok: true,
      source: "settings",
      endpoint: `${collected.url}/v1/logs`,
    });
    expect(collected.requests).toHaveLength(1);
    expect(collected.requests[0]?.headers.authorization).toBe(SECRET);
    expect(jsonLogs(collected.requests)[0]?.body).toBe("Test log from tiny-agents");
    const got = await api<ObservabilityData>(app, "/api/v1/observability", { token });
    expect(got.body.data?.active).toBe("off");
  });

  it("uses the saved headers when the form leaves them unchanged", async () => {
    const collected = await collector();
    const { token } = await signIn(app);
    await save(token, { enabled: false, endpoint: collected.url, headers: `X-Key: ${SECRET}` });
    await test(token, { endpoint: collected.url });
    expect(collected.requests[0]?.headers["x-key"]).toBe(SECRET);
  });

  it("shows the collector's exact refusal", async () => {
    const collected = await collector();
    collected.status = 401;
    const { token } = await signIn(app);
    const result = await test(token, { endpoint: collected.url });
    expect(result.body.data).toMatchObject({ ok: false, endpoint: `${collected.url}/v1/logs` });
    const error = result.body.data?.ok === false ? result.body.data.error : "";
    expect(error).toContain("HTTP 401");
    expect(error).toContain("nope");
  });

  it("shows the connection error when nothing listens", async () => {
    vi.useRealTimers();
    const { token } = await signIn(app);
    const result = await test(token, { endpoint: await closedPortUrl() });
    expect(result.body.data?.ok).toBe(false);
    const error = result.body.data?.ok === false ? result.body.data.error : "";
    expect(error).toContain("ECONNREFUSED");
  });

  it("says export is off when neither settings nor the environment configure it", async () => {
    const { token } = await signIn(app);
    const result = await test(token, { enabled: false, endpoint: "" });
    expect(result.body.data).toMatchObject({ ok: false, endpoint: null });
  });
});

describe("standard OTEL_* environment variables", () => {
  it("export when Settings is off, showing the endpoint and header names but never values", async () => {
    const collected = await collector();
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", collected.url);
    vi.stubEnv("OTEL_EXPORTER_OTLP_PROTOCOL", "http/json");
    vi.stubEnv("OTEL_EXPORTER_OTLP_HEADERS", "x-env-key=env-secret-value");
    vi.stubEnv("OTEL_SERVICE_NAME", "from-env");
    const { token } = await signIn(app);
    const got = await api<ObservabilityData>(app, "/api/v1/observability", { token });
    expect(got.body.data?.active).toBe("environment");
    expect(got.body.data?.environment).toEqual({
      endpoint: `${collected.url}/v1/logs`,
      protocol: "http/json",
      headers: ["x-env-key"],
      problem: null,
    });
    expect(JSON.stringify(got.body)).not.toContain("env-secret-value");

    await applyLogExport();
    logger.info("from the environment");
    await flush();
    expect(collected.requests[0]?.headers["x-env-key"]).toBe("env-secret-value");
    const record = jsonLogs(collected.requests).find((r) => r.body === "from the environment");
    expect(record).toMatchObject({
      body: "from the environment",
      resource: { "service.name": "from-env" },
    });
  });

  it("give way to Settings when export is on there, without leaking their headers", async () => {
    const fromEnv = await collector();
    const fromSettings = await collector();
    vi.stubEnv("OTEL_EXPORTER_OTLP_LOGS_ENDPOINT", `${fromEnv.url}/v1/logs`);
    vi.stubEnv("OTEL_EXPORTER_OTLP_HEADERS", "x-env-key=env-secret-value");
    const { token } = await signIn(app);
    const saved = await save(token, { endpoint: fromSettings.url });
    expect(saved.body.data?.active).toBe("settings");
    logger.info("settings wins");
    await flush();
    expect(fromEnv.requests).toHaveLength(0);
    expect(fromSettings.requests).toHaveLength(1);
    expect(fromSettings.requests[0]?.headers["x-env-key"]).toBeUndefined();

    const off = await save(token, { enabled: false, endpoint: fromSettings.url });
    expect(off.body.data?.active).toBe("environment");
    expect(appRoot().logExport?.plan.source).toBe("environment");
  });

  it("stay off when OTEL_LOGS_EXPORTER is none or the protocol is grpc", async () => {
    vi.stubEnv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://collector:4318");
    vi.stubEnv("OTEL_LOGS_EXPORTER", "none");
    const { token } = await signIn(app);
    const none = await api<ObservabilityData>(app, "/api/v1/observability", { token });
    expect(none.body.data?.active).toBe("off");
    expect(none.body.data?.environment?.problem).toContain("none");

    vi.stubEnv("OTEL_LOGS_EXPORTER", "otlp");
    vi.stubEnv("OTEL_EXPORTER_OTLP_PROTOCOL", "grpc");
    const grpc = await api<ObservabilityData>(app, "/api/v1/observability", { token });
    expect(grpc.body.data?.active).toBe("off");
    expect(grpc.body.data?.environment?.problem).toContain("grpc");
  });
});
