import { endpoint } from "./endpoint";

export const OTLP_PROTOCOLS = ["http/protobuf", "http/json"] as const;

export type OtlpProtocol = (typeof OTLP_PROTOCOLS)[number];

export const DEFAULT_SERVICE_NAME = "tiny-agents";

export const HEADER_MASK = "••••••••";

export interface LogExportSettings {
  enabled: boolean;
  endpoint: string;
  protocol: OtlpProtocol;
  serviceName: string;
}

interface MaskedHeader {
  name: string;
  value: string;
}

export interface EnvironmentExport {
  endpoint: string;
  protocol: string;
  headers: string[];
  problem: string | null;
}

export type LogExportSource = "settings" | "environment" | "off";

export interface ObservabilityData {
  settings: LogExportSettings & { headers: MaskedHeader[] };
  environment: EnvironmentExport | null;
  active: LogExportSource;
}

export interface SaveObservabilityBody extends LogExportSettings {
  headers: string | null;
}

export type TestLogResult =
  | { ok: true; source: "settings" | "environment"; endpoint: string }
  | { ok: false; endpoint: string | null; error: string };

export function isOtlpProtocol(value: string): value is OtlpProtocol {
  return (OTLP_PROTOCOLS as readonly string[]).includes(value);
}

export const observabilityEndpoints = {
  get: endpoint<ObservabilityData>()("get", "/observability"),
  save: endpoint<ObservabilityData, SaveObservabilityBody>()("put", "/observability"),
  test: endpoint<TestLogResult, SaveObservabilityBody>()("post", "/observability/test"),
};
