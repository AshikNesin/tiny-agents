---
"tiny-agents": minor
---

Send the server's logs to an OpenTelemetry collector. Turn it on in Settings → Observability with the collector's OTLP endpoint, protocol (HTTP protobuf or JSON), service name and auth headers, which are stored encrypted and shown masked. "Send test log" shows whether the collector took it, or the exact error. Changes apply without a restart. The standard `OTEL_EXPORTER_OTLP_*` variables work too when export is off in Settings.
