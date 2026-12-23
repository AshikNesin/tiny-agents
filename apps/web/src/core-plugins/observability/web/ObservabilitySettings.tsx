import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import { Input } from "@groot/ui/input";
import { Label } from "@groot/ui/label";
import { cn } from "@groot/ui/lib/utils";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@groot/ui/select";
import { Textarea } from "@groot/ui/textarea";
import {
  DEFAULT_SERVICE_NAME,
  OTLP_PROTOCOLS,
  isOtlpProtocol,
  type EnvironmentExport,
  type LogExportSettings,
  type ObservabilityData,
  type SaveObservabilityBody,
  type TestLogResult,
} from "../../../shared/api/observability";
import { errorMessage } from "../../../client/lib/errors";
import { useObservability, useObservabilityActions } from "./queries";
import {
  SETTINGS_ROW,
  SettingsGroup,
  SettingsRow,
  StatusDot,
  SwitchRow,
} from "../../../client/components/SettingsRows";

const PROTOCOL_LABELS: Record<(typeof OTLP_PROTOCOLS)[number], string> = {
  "http/protobuf": "http/protobuf (default)",
  "http/json": "http/json",
};

function formFrom(data: ObservabilityData): LogExportSettings {
  const { enabled, endpoint, protocol, serviceName } = data.settings;
  return { enabled, endpoint, protocol, serviceName };
}

function sameForm(a: LogExportSettings, b: LogExportSettings): boolean {
  return (
    a.enabled === b.enabled &&
    a.endpoint === b.endpoint &&
    a.protocol === b.protocol &&
    a.serviceName === b.serviceName
  );
}

function activeText(data: ObservabilityData): string {
  if (data.active === "settings") return "Exporting logs with the settings below";
  if (data.active === "environment" && data.environment) {
    return `Exporting logs to ${data.environment.endpoint}, set by the environment`;
  }
  return "Off";
}

export function ObservabilitySettings() {
  const resource = useObservability();
  if (resource.status === "loading") {
    return <SkeletonList label="Loading log export" rows={3} leading="none" secondaryLine />;
  }
  if (resource.status === "failed") {
    return <p className="text-muted-foreground text-sm">{resource.loadError}</p>;
  }
  return <LogExportForm data={resource.data} />;
}

function LogExportForm({ data }: { data: ObservabilityData }) {
  const { save, test } = useObservabilityActions();
  const saved = formFrom(data);
  const [draft, setDraft] = useState<LogExportSettings | null>(null);
  const [headers, setHeaders] = useState<string | null>(null);
  const [result, setResult] = useState<TestLogResult | null>(null);
  const form = draft ?? saved;
  const changed = headers !== null || (draft !== null && !sameForm(draft, saved));
  const body: SaveObservabilityBody = { ...form, headers };

  const edit = (next: Partial<LogExportSettings>) => {
    setDraft({ ...form, ...next });
    setResult(null);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!changed) return;
    try {
      await save.mutateAsync(body);
      setDraft(null);
      setHeaders(null);
      toast.success(form.enabled ? "Log export saved and applied" : "Log export settings saved");
    } catch (error) {
      toast.error(errorMessage(error, "Could not save log export"));
    }
  };

  const sendTest = async () => {
    setResult(null);
    try {
      setResult(await test.mutateAsync(body));
    } catch (error) {
      setResult({ ok: false, endpoint: null, error: errorMessage(error, "Could not send") });
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-8">
      <SettingsGroup
        title="Log export"
        description="Send the server's logs to an OpenTelemetry collector over OTLP. Changes apply as soon as you save, without a restart."
      >
        <SettingsRow
          label="Status"
          description={
            <StatusDot tone={data.active === "off" ? "muted" : "success"}>
              {activeText(data)}
            </StatusDot>
          }
        />
        {data.environment && <EnvironmentRow environment={data.environment} />}
        <SwitchRow
          label="Export logs"
          description={
            data.environment
              ? "On here, these settings replace the environment's."
              : "Off by default. Nothing is collected or sent while it is off."
          }
          checked={form.enabled}
          onChange={(enabled) => edit({ enabled })}
        />
      </SettingsGroup>

      <SettingsGroup title="Collector">
        <div className={cn(SETTINGS_ROW, "space-y-4")}>
          <Field
            id="otel-endpoint"
            label="OTLP endpoint"
            hint="The collector's OTLP/HTTP address. /v1/logs is added unless the URL already ends with it."
          >
            <Input
              id="otel-endpoint"
              autoComplete="off"
              inputMode="url"
              placeholder="http://localhost:4318"
              value={form.endpoint}
              onChange={(event) => edit({ endpoint: event.target.value })}
            />
          </Field>
          <Field id="otel-protocol" label="Protocol">
            <Select
              value={form.protocol}
              onValueChange={(next) => {
                if (typeof next === "string" && isOtlpProtocol(next)) edit({ protocol: next });
              }}
            >
              <SelectTrigger id="otel-protocol" aria-label="Protocol" className="w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {OTLP_PROTOCOLS.map((protocol) => (
                  <SelectItem key={protocol} value={protocol}>
                    {PROTOCOL_LABELS[protocol]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field
            id="otel-service"
            label="Service name"
            hint={`Sent as service.name. Empty uses ${DEFAULT_SERVICE_NAME}.`}
          >
            <Input
              id="otel-service"
              autoComplete="off"
              placeholder={DEFAULT_SERVICE_NAME}
              value={form.serviceName}
              onChange={(event) => edit({ serviceName: event.target.value })}
            />
          </Field>
          <HeadersField
            saved={data.settings.headers}
            value={headers}
            onChange={(next) => {
              setHeaders(next);
              setResult(null);
            }}
          />
        </div>
      </SettingsGroup>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={!changed || save.isPending}>
            {save.isPending ? "Saving…" : "Save"}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={test.isPending}
            onClick={() => void sendTest()}
          >
            {test.isPending ? "Sending…" : "Send test log"}
          </Button>
        </div>
        <TestOutcome result={result} />
      </div>
    </form>
  );
}

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
    </div>
  );
}

function HeadersField({
  saved,
  value,
  onChange,
}: {
  saved: ObservabilityData["settings"]["headers"];
  value: string | null;
  onChange: (next: string | null) => void;
}) {
  const editing = value !== null || saved.length === 0;
  return (
    <div className="space-y-1.5">
      <Label htmlFor="otel-headers">Headers</Label>
      {!editing ? (
        <div className="flex flex-wrap items-start justify-between gap-2">
          <ul aria-label="Saved headers" className="space-y-0.5 text-sm">
            {saved.map((header) => (
              <li key={header.name}>
                {header.name}: <span className="text-muted-foreground">{header.value}</span>
              </li>
            ))}
          </ul>
          <div className="flex gap-1.5">
            <Button type="button" size="sm" variant="outline" onClick={() => onChange("")}>
              Replace
            </Button>
          </div>
        </div>
      ) : (
        <>
          <Textarea
            id="otel-headers"
            autoComplete="off"
            spellCheck={false}
            placeholder="Authorization: Bearer …"
            value={value ?? ""}
            onChange={(event) => onChange(event.target.value)}
          />
          {saved.length > 0 && (
            <Button type="button" size="sm" variant="ghost" onClick={() => onChange(null)}>
              Keep the saved headers
            </Button>
          )}
        </>
      )}
      <p className="text-muted-foreground text-xs">
        One per line, such as an auth token. Stored encrypted and never shown again; save an empty
        box to remove them.
      </p>
    </div>
  );
}

function EnvironmentRow({ environment }: { environment: EnvironmentExport }) {
  const headers =
    environment.headers.length > 0 ? `, headers ${environment.headers.join(", ")}` : "";
  return (
    <SettingsRow
      label="Configured by environment"
      description={
        <>
          <span className="block break-all">
            {environment.endpoint} ({environment.protocol}
            {headers})
          </span>
          {environment.problem ? (
            <span className="text-destructive block">{environment.problem}</span>
          ) : (
            <span className="block">
              From the standard OTEL_EXPORTER_OTLP_* variables. Turning export on here overrides
              them.
            </span>
          )}
        </>
      }
    />
  );
}

function TestOutcome({ result }: { result: TestLogResult | null }) {
  if (!result) return null;
  return (
    <p
      role="status"
      className={cn("text-sm break-words", result.ok ? "text-success" : "text-destructive")}
    >
      {result.ok
        ? `The collector at ${result.endpoint} accepted the test log.`
        : result.endpoint
          ? `${result.endpoint}: ${result.error}`
          : result.error}
    </p>
  );
}
