import {
  SeverityNumber,
  type Attributes,
  type LogRecord as OtelLogRecord,
} from "@opentelemetry/api";
import { ExportResultCode, type ExportResult } from "@opentelemetry/core";
import { OTLPLogExporter as JsonEnvironmentExporter } from "@opentelemetry/exporter-logs-otlp-http";
import { OTLPLogExporter as ProtobufEnvironmentExporter } from "@opentelemetry/exporter-logs-otlp-proto";
import {
  OTLPExporterBase,
  OTLPExporterError,
  getSharedConfigurationDefaults,
} from "@opentelemetry/otlp-exporter-base";
import {
  createOtlpHttpExportDelegate,
  httpAgentFactoryFromOptions,
} from "@opentelemetry/otlp-exporter-base/node-http";
import {
  JsonLogsSerializer,
  LogsExporterMetricsHelper,
  ProtobufLogsSerializer,
} from "@opentelemetry/otlp-transformer";
import { detectResources, envDetector, resourceFromAttributes } from "@opentelemetry/resources";
import {
  BatchLogRecordProcessor,
  LoggerProvider,
  SimpleLogRecordProcessor,
  type LogRecordExporter,
  type ReadableLogRecord,
} from "@opentelemetry/sdk-logs";
import { config } from "@groot/core/config";
import {
  addLogForwarder,
  getRequestContext,
  isLevelEnabled,
  logger,
  type LogLevel,
  type LogRecord,
} from "@groot/core/logger";
import { app } from "../../app-root";
import { DEFAULT_SERVICE_NAME, type OtlpProtocol } from "../../../shared/api/observability";
import { savedPlan, type ExportPlan } from "./observability.settings";

const SEVERITY: Record<Exclude<LogLevel, "silent">, SeverityNumber> = {
  trace: SeverityNumber.TRACE,
  debug: SeverityNumber.DEBUG,
  info: SeverityNumber.INFO,
  warn: SeverityNumber.WARN,
  error: SeverityNumber.ERROR,
  fatal: SeverityNumber.FATAL,
};

const BATCH = {
  maxQueueSize: 2048,
  maxExportBatchSize: 512,
  scheduledDelayMillis: 2000,
  exportTimeoutMillis: 10_000,
};

const BACKOFF = { firstMillis: 1000, maxMillis: 60_000 };

const EXPORT_TIMEOUT_MILLIS = 10_000;
const TEST_TIMEOUT_MILLIS = 3000;
const SHUTDOWN_WAIT_MILLIS = 5000;
const ERROR_KEYS: ReadonlySet<string> = new Set(["err", "error"]);

function shutdownFailed(error: unknown): void {
  logger.warn({ error }, "A log exporter did not shut down cleanly");
}

export interface LogExport {
  plan: ExportPlan;
  provider: LoggerProvider;
  detach: () => void;
}

export type Clock = () => number;

function settingsExporter(
  plan: Extract<ExportPlan, { source: "settings" }>,
  timeoutMillis: number,
): LogRecordExporter {
  const json = plan.protocol === "http/json";
  const delegate = createOtlpHttpExportDelegate(
    {
      ...getSharedConfigurationDefaults(),
      timeoutMillis,
      concurrencyLimit: 2,
      url: plan.url,
      headers: async () => ({
        ...plan.headers,
        "Content-Type": json ? "application/json" : "application/x-protobuf",
      }),
      agentFactory: httpAgentFactoryFromOptions({ keepAlive: true }),
    },
    json ? JsonLogsSerializer : ProtobufLogsSerializer,
    json ? "otlp_http_json_log_exporter" : "otlp_http_log_exporter",
    LogsExporterMetricsHelper,
    undefined,
  );
  return new OTLPExporterBase(delegate);
}

function environmentExporter(protocol: OtlpProtocol, timeoutMillis?: number): LogRecordExporter {
  const options = timeoutMillis === undefined ? {} : { timeoutMillis };
  return protocol === "http/json"
    ? new JsonEnvironmentExporter(options)
    : new ProtobufEnvironmentExporter(options);
}

function exporterFor(plan: ExportPlan, timeoutMillis?: number): LogRecordExporter {
  return plan.source === "settings"
    ? settingsExporter(plan, timeoutMillis ?? EXPORT_TIMEOUT_MILLIS)
    : environmentExporter(plan.protocol, timeoutMillis);
}

function resourceFor(plan: ExportPlan) {
  const release = config.sentry.release;
  const named = resourceFromAttributes({
    "service.name": DEFAULT_SERVICE_NAME,
    ...(release ? { "service.version": release } : {}),
  }).merge(detectResources({ detectors: [envDetector] }));
  return plan.source === "settings"
    ? named.merge(resourceFromAttributes({ "service.name": plan.serviceName }))
    : named;
}

export function withBackoff(inner: LogRecordExporter, now: Clock = Date.now): LogRecordExporter {
  let failures = 0;
  let resumeAt = 0;
  return {
    export(logs: ReadableLogRecord[], done: (result: ExportResult) => void) {
      if (now() < resumeAt) {
        done({
          code: ExportResultCode.FAILED,
          error: new Error("The collector failed recently; logs are dropped until it is retried."),
        });
        return;
      }
      inner.export(logs, (result) => {
        if (result.code === ExportResultCode.SUCCESS) {
          failures = 0;
        } else {
          failures += 1;
          resumeAt = now() + Math.min(BACKOFF.maxMillis, BACKOFF.firstMillis * 2 ** (failures - 1));
        }
        done(result);
      });
    },
    forceFlush: () => inner.forceFlush(),
    shutdown: () => inner.shutdown(),
  };
}

function isSerializedError(
  value: unknown,
): value is { name?: unknown; message: string; stack?: unknown } {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { message?: unknown }).message === "string"
  );
}

function attributeValue(value: unknown): Attributes[string] {
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "bigint") return value.toString();
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function toOtelRecord(record: LogRecord): OtelLogRecord {
  const { level, time, msg, ...data } = record;
  const attributes: Attributes = {};
  let exception = false;
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined || value === null) continue;
    if (!exception && ERROR_KEYS.has(key) && isSerializedError(value)) {
      exception = true;
      if (typeof value.name === "string") attributes["exception.type"] = value.name;
      attributes["exception.message"] = value.message;
      if (typeof value.stack === "string") attributes["exception.stacktrace"] = value.stack;
      continue;
    }
    attributes[key] = attributeValue(value);
  }
  const requestId = getRequestContext()?.requestId;
  if (requestId && attributes.requestId === undefined) attributes.requestId = requestId;
  return {
    timestamp: new Date(time),
    severityNumber: level === "silent" ? SeverityNumber.UNSPECIFIED : SEVERITY[level],
    severityText: level.toUpperCase(),
    body: msg,
    attributes,
  };
}

export interface ExportTiming {
  now?: Clock;
  exportTimeoutMillis?: number;
}

export function openLogExport(plan: ExportPlan, timing: ExportTiming = {}): LogExport {
  const exporter = withBackoff(
    exporterFor(plan, timing.exportTimeoutMillis),
    timing.now ?? Date.now,
  );
  const provider = new LoggerProvider({
    resource: resourceFor(plan),
    processors: [new BatchLogRecordProcessor({ exporter, ...BATCH })],
  });
  const otel = provider.getLogger("tiny-agents");
  const detach = addLogForwarder((record) => {
    if (isLevelEnabled(record.level)) otel.emit(toOtelRecord(record));
  });
  return { plan, provider, detach };
}

export async function closeLogExport(running: LogExport): Promise<void> {
  running.detach();
  let timer: NodeJS.Timeout | undefined;
  const waited = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, SHUTDOWN_WAIT_MILLIS);
    timer.unref();
  });
  await Promise.race([running.provider.shutdown().catch(shutdownFailed), waited]);
  clearTimeout(timer);
}

export async function applyLogExport(plan: ExportPlan | null = savedPlan()): Promise<void> {
  const previous = app().logExport;
  app().logExport = plan ? openLogExport(plan) : undefined;
  if (previous) await closeLogExport(previous);
  if (plan) logger.info({ source: plan.source, endpoint: plan.url }, "Exporting logs over OTLP");
}

export async function stopLogExport(): Promise<void> {
  const previous = app().logExport;
  app().logExport = undefined;
  if (previous) await closeLogExport(previous);
}

function describeFailure(error: unknown): string {
  if (error instanceof OTLPExporterError) {
    const status = error.code ? `HTTP ${error.code}` : "";
    const detail = [error.message, error.data].filter((part) => part && part !== status).join(": ");
    return [status, detail].filter(Boolean).join(" ").trim() || "The collector refused the log.";
  }
  if (error instanceof Error) {
    const cause = error.cause instanceof Error ? ` (${error.cause.message})` : "";
    return `${error.message}${cause}`;
  }
  return String(error ?? "The collector refused the log.");
}

export async function sendTestLog(plan: ExportPlan): Promise<string | null> {
  const exporter = exporterFor(plan, TEST_TIMEOUT_MILLIS);
  let outcome: ExportResult | undefined;
  const provider = new LoggerProvider({
    resource: resourceFor(plan),
    processors: [
      new SimpleLogRecordProcessor({
        exporter: {
          export: (logs, done) =>
            exporter.export(logs, (result) => {
              outcome = result;
              done(result);
            }),
          forceFlush: () => exporter.forceFlush(),
          shutdown: () => exporter.shutdown(),
        },
      }),
    ],
  });
  provider.getLogger("tiny-agents").emit({
    severityNumber: SeverityNumber.INFO,
    severityText: "INFO",
    body: "Test log from tiny-agents",
    attributes: { "tiny_agents.test": true },
  });
  try {
    await provider.forceFlush();
  } finally {
    await provider.shutdown().catch(shutdownFailed);
  }
  if (!outcome) return "The exporter never answered.";
  return outcome.code === ExportResultCode.SUCCESS ? null : describeFailure(outcome.error);
}
