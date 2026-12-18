# ADR 0115: Logs export over OTLP, set up in Settings or the standard env

- Status: **accepted**
- Date: 2026-12-18

## Context

The owner wants the server's logs in their own observability stack, set up in
the web app rather than through yet another env variable name. OpenTelemetry
already has standard env variables for this, which existing deployments and
platforms set.

## Decision

- **One export, logs only.** `log-export.ts` builds an `@opentelemetry/sdk-logs`
  `LoggerProvider` with a `BatchLogRecordProcessor` and an OTLP/HTTP exporter
  (protobuf or JSON). The core logger gained `addLogForwarder`, a set of
  forwarders that replaced the single `forward` slot, so Sentry and OTLP each
  add one. Only records at or above the server's log level are exported.
- **Settings first, then the standard env, else off.** Settings (stored as
  the `otelLogs` option, headers as the sealed hidden secret `otelHeaders`)
  win when export is on there. Otherwise `OTEL_EXPORTER_OTLP_(LOGS_)ENDPOINT`
  turns it on, read by the SDK's own env handling; `OTEL_LOGS_EXPORTER=none`
  or a gRPC protocol keeps it off and Settings says why. No tiny-agents env
  name is added.
- **Settings headers go only to the Settings endpoint.** The SDK's exporter
  class merges `OTEL_EXPORTER_OTLP_HEADERS` into whatever it is given, so the
  Settings path builds its exporter from `createOtlpHttpExportDelegate` with
  its own headers. The environment path uses the stock `OTLPLogExporter`.
- **Headers are write-only.** The API returns header names with a fixed mask,
  and environment headers by name only.
- **Live, and never in the way.** Saving swaps the forwarder at once and shuts
  the old provider down in the background (bounded by `SHUTDOWN_WAIT_MILLIS`).
  The batch queue drops on overflow; `withBackoff` drops batches for a
  doubling wait after a failed export. With export off there is no provider
  and no forwarder.
- **Send test log** exports one record with the unsaved form and returns the
  exporter's error text (HTTP status and body, or the socket error).

## Consequences

- Traces and metrics are not exported; they would reuse the same Settings
  section and plan.
- gRPC collectors need an OTLP/HTTP receiver.
- A collector that accepts logs but fails later is not surfaced in Settings;
  only the test log shows an error.
