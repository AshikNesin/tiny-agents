import { z } from "zod";
import { Boom } from "@groot/core/errors";
import { parseJson } from "@tiny-agents/std";
import { appEnv, type AppEnv } from "../../env";
import { readHiddenSecret, readSetting, saveHiddenSecret, saveSetting } from "../options/options";
import {
  DEFAULT_SERVICE_NAME,
  HEADER_MASK,
  OTLP_PROTOCOLS,
  isOtlpProtocol,
  type EnvironmentExport,
  type LogExportSettings,
  type LogExportSource,
  type ObservabilityData,
  type OtlpProtocol,
  type SaveObservabilityBody,
} from "../../../shared/api/observability";

const SETTINGS_KEY = "otelLogs";
const HEADERS_KEY = "otelHeaders";
const LOGS_PATH = "/v1/logs";

const settingsSchema = z.object({
  enabled: z.boolean(),
  endpoint: z.string(),
  protocol: z.enum(OTLP_PROTOCOLS),
  serviceName: z.string(),
});

const headersSchema = z.record(z.string(), z.string());

const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

export type ExportPlan =
  | {
      source: "settings";
      url: string;
      protocol: OtlpProtocol;
      headers: Record<string, string>;
      serviceName: string;
    }
  | { source: "environment"; url: string; protocol: OtlpProtocol };

const DEFAULT_SETTINGS: LogExportSettings = {
  enabled: false,
  endpoint: "",
  protocol: "http/protobuf",
  serviceName: DEFAULT_SERVICE_NAME,
};

function readLogExportSettings(): LogExportSettings {
  const text = readSetting(SETTINGS_KEY, {});
  return text === undefined
    ? DEFAULT_SETTINGS
    : parseJson(`option ${SETTINGS_KEY}`, text, settingsSchema);
}

function readExportHeaders(): Record<string, string> {
  const text = readHiddenSecret(HEADERS_KEY);
  return text === undefined ? {} : parseJson(`option ${HEADERS_KEY}`, text, headersSchema);
}

function parseHeaderLines(text: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (line === "") continue;
    const split = line.search(/[:=]/);
    const name = split > 0 ? line.slice(0, split).trim() : "";
    const value = split > 0 ? line.slice(split + 1).trim() : "";
    if (!HEADER_NAME.test(name) || value === "") {
      throw Boom.badRequest(
        `Header line ${index + 1} isn't "Name: value". Put one header on each line, e.g. Authorization: Bearer abc.`,
      );
    }
    headers[name] = value;
  }
  return headers;
}

function logsUrl(endpoint: string): string {
  const url = new URL(endpoint);
  if (!url.pathname.endsWith(LOGS_PATH)) {
    url.pathname = `${url.pathname.replace(/\/+$/, "")}${LOGS_PATH}`;
  }
  return url.href;
}

function endpointProblem(endpoint: string): string | undefined {
  if (!/^https?:\/\/\S+$/.test(endpoint)) {
    return "Enter the collector URL, starting with http:// or https://, e.g. http://localhost:4318.";
  }
  try {
    logsUrl(endpoint);
    return undefined;
  } catch {
    return `"${endpoint}" is not a URL.`;
  }
}

export interface DraftExport {
  settings: LogExportSettings;
  headers: Record<string, string>;
}

export function draftFrom(body: SaveObservabilityBody): DraftExport {
  const endpoint = body.endpoint.trim();
  const serviceName = body.serviceName.trim() || DEFAULT_SERVICE_NAME;
  if (!isOtlpProtocol(body.protocol)) {
    throw Boom.badRequest(`Pick ${OTLP_PROTOCOLS.join(" or ")}.`);
  }
  if (body.enabled || endpoint !== "") {
    const problem = endpointProblem(endpoint);
    if (problem) throw Boom.badRequest(problem);
  }
  return {
    settings: { enabled: body.enabled, endpoint, protocol: body.protocol, serviceName },
    headers: body.headers === null ? readExportHeaders() : parseHeaderLines(body.headers),
  };
}

export function saveLogExportSettings(draft: DraftExport, replaceHeaders: boolean): void {
  if (replaceHeaders) {
    saveHiddenSecret(
      HEADERS_KEY,
      Object.keys(draft.headers).length === 0 ? "" : JSON.stringify(draft.headers),
    );
  }
  saveSetting(SETTINGS_KEY, {}, JSON.stringify(draft.settings));
}

function headerNames(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((pair) => {
      const name = pair.split("=")[0]?.trim() ?? "";
      try {
        return decodeURIComponent(name);
      } catch {
        return name;
      }
    })
    .filter((name) => name !== "");
}

function withoutCredentials(raw: string): string {
  try {
    const url = new URL(raw);
    url.username = "";
    url.password = "";
    return url.href;
  } catch {
    return raw;
  }
}

function environmentUrl(env: AppEnv): string | undefined {
  const signal = env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT;
  if (signal) return signal;
  const base = env.OTEL_EXPORTER_OTLP_ENDPOINT;
  if (!base) return undefined;
  return `${base.replace(/\/+$/, "")}${LOGS_PATH}`;
}

function environmentProblem(env: AppEnv, protocol: string): string | null {
  const exporters = (env.OTEL_LOGS_EXPORTER ?? "otlp")
    .split(",")
    .map((name) => name.trim().toLowerCase());
  if (exporters.includes("none")) {
    return "OTEL_LOGS_EXPORTER is none, so the environment exports nothing.";
  }
  if (!exporters.includes("otlp")) {
    return `OTEL_LOGS_EXPORTER is ${env.OTEL_LOGS_EXPORTER}; only otlp is supported.`;
  }
  if (!isOtlpProtocol(protocol)) {
    return `The environment asks for ${protocol}; only ${OTLP_PROTOCOLS.join(" and ")} are supported.`;
  }
  return null;
}

export function environmentExport(env: AppEnv = appEnv()): EnvironmentExport | null {
  const url = environmentUrl(env);
  if (!url) return null;
  const protocol =
    env.OTEL_EXPORTER_OTLP_LOGS_PROTOCOL ?? env.OTEL_EXPORTER_OTLP_PROTOCOL ?? "http/protobuf";
  const headers = [
    ...new Set([
      ...headerNames(env.OTEL_EXPORTER_OTLP_HEADERS),
      ...headerNames(env.OTEL_EXPORTER_OTLP_LOGS_HEADERS),
    ]),
  ];
  return {
    endpoint: withoutCredentials(url),
    protocol,
    headers,
    problem: environmentProblem(env, protocol),
  };
}

export function planFor(
  draft: DraftExport,
  environment: EnvironmentExport | null,
): ExportPlan | null {
  const { settings } = draft;
  if (settings.enabled) {
    return {
      source: "settings",
      url: logsUrl(settings.endpoint),
      protocol: settings.protocol,
      headers: draft.headers,
      serviceName: settings.serviceName,
    };
  }
  if (environment && environment.problem === null && isOtlpProtocol(environment.protocol)) {
    return { source: "environment", url: environment.endpoint, protocol: environment.protocol };
  }
  return null;
}

export function savedPlan(env: AppEnv = appEnv()): ExportPlan | null {
  return planFor(
    { settings: readLogExportSettings(), headers: readExportHeaders() },
    environmentExport(env),
  );
}

export function observabilityData(env: AppEnv = appEnv()): ObservabilityData {
  const settings = readLogExportSettings();
  const headers = readExportHeaders();
  const environment = environmentExport(env);
  const plan = planFor({ settings, headers }, environment);
  const active: LogExportSource = plan?.source ?? "off";
  return {
    settings: {
      ...settings,
      headers: Object.keys(headers).map((name) => ({ name, value: HEADER_MASK })),
    },
    environment,
    active,
  };
}
