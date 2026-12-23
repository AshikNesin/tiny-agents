# Log export (OpenTelemetry)

tiny-agents can send the server's structured logs to any OpenTelemetry
collector over OTLP/HTTP (Grafana, Honeycomb, Datadog, an OpenTelemetry
Collector, ...). It is off by default; while it is off, no exporter exists and
the logger does no extra work.

## Turn it on in Settings

**Settings → Server** (Log export):

- **Export logs**: the switch.
- **OTLP endpoint**: the collector's OTLP/HTTP address, such as
  `http://localhost:4318`. `/v1/logs` is added unless the URL ends with it.
- **Protocol**: `http/protobuf` (default) or `http/json`. gRPC is not supported.
- **Service name**: `service.name` on every log; empty means `tiny-agents`.
- **Headers**: one `Name: value` per line, for auth tokens. They are sealed
  with `SECRETS_KEY`, and the page only ever shows their names.
- **Send test log** sends one log with what is in the form (saved headers are
  used when the box is untouched) and shows the collector's answer or the exact
  error.

Saving applies at once: the old exporter is flushed and shut down in the
background and a new one takes over, with no restart.

## Or with the standard environment variables

With export off in Settings, the standard variables configure it:
`OTEL_EXPORTER_OTLP_ENDPOINT` or `OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`, the
matching `_HEADERS` and `_PROTOCOL`, `OTEL_SERVICE_NAME`,
`OTEL_RESOURCE_ATTRIBUTES`, and `OTEL_LOGS_EXPORTER` (`none` turns it off).
The OpenTelemetry SDK reads them itself. Settings shows the endpoint and header
names they set, never header values. Turning export on in Settings overrides
them, and their headers are not sent to the Settings endpoint.

## What is sent

Every log the server writes at or above `LOG_LEVEL`: the message as the body,
the level as severity, every field as an attribute (objects as JSON), an
`err`/`error` field as `exception.*`, and `requestId` inside a request. When a
span is active (Sentry tracing), its trace and span ids are attached.

Every log carries the build as `service.version` when the release is known (see
[Sentry source maps](sentry-source-maps.md)). A bot turn that ends in an error
is logged as `Bot turn failed`, with the conversation, its kind, the bot and the
model, wherever the turn ran. A crash is logged as fatal, and the queue is
flushed before the process exits.

Logs are batched (`BATCH` in
`apps/web/src/server/api/observability/log-export.ts`). When the collector is
down, the queue drops the overflow and export backs off (`BACKOFF`, doubling up
to a minute); the app itself never waits on the collector.

The code is in `apps/web/src/server/api/observability/`; the decision is
[ADR 0115](../adr/0115-logs-export-over-otlp-from-settings.md).
