import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@groot/ui/dialog";
import { ErrorState } from "@groot/ui/empty-state";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { Field } from "@groot/ui/form";
import { Input } from "@groot/ui/input";
import { Label } from "@groot/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@groot/ui/select";
import { Switch } from "@groot/ui/switch";
import { Textarea } from "@groot/ui/textarea";
import { cn } from "@groot/ui/lib/utils";
import { PageLayout } from "@groot/shell/components/layout/PageLayout";
import { Section } from "@groot/shell/components/layout/Section";
import type {
  ConnectionToolDetail as ToolDetail,
  ToolCallResult,
} from "../../../shared/api/connections";
import {
  useConnectionMutations,
  useConnectionTool,
  useSetConnectionTool,
} from "../../queries/connections";
import { onConnectionChange } from "../../store/bots";
import { PaneTabs } from "../../components/PaneTabs";
import { StatusDot, codeBlockClass, rowsClass } from "../../components/library";
import { errorMessage } from "../../components/connections/connection-status";
import {
  buildArgs,
  exampleArgs,
  hasOpenShape,
  initialValues,
  parseArgsJson,
  schemaFields,
  valuesFromArgs,
  type FieldValues,
  type SchemaField,
} from "../../components/connections/tool-schema";

const UNSET = "__unset__";
const monoClass = "font-mono text-[13px]";

function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

function prettyText(text: string): string {
  try {
    return pretty(JSON.parse(text));
  } catch {
    return text;
  }
}

function behaviorBadges(tool: ToolDetail): string[] {
  return [
    tool.readOnly ? "read-only" : "may change data",
    ...(tool.idempotent ? ["idempotent"] : []),
    ...(tool.destructive ? ["destructive"] : []),
    ...(tool.openWorld ? ["open world"] : []),
  ];
}

const SCHEMA_TABS = [
  { key: "fields", label: "Fields" },
  { key: "json", label: "JSON Schema" },
] as const;

function SchemaSection({
  title,
  schema,
  label,
}: {
  title: string;
  schema: Record<string, unknown>;
  label: string;
}) {
  const fields = useMemo(() => schemaFields(schema), [schema]);
  const open = hasOpenShape(schema);
  const [tab, setTab] = useState<"fields" | "json">(fields.length > 0 ? "fields" : "json");
  return (
    <Section
      title={title}
      actions={
        <PaneTabs label={`${title} view`} tabs={SCHEMA_TABS} value={tab} onChange={setTab} />
      }
    >
      {tab === "json" ? (
        <pre className={codeBlockClass}>{pretty(schema)}</pre>
      ) : fields.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {open ? `No fixed ${label}; see the JSON Schema.` : `No ${label}.`}
        </p>
      ) : (
        <ul role="list" className={rowsClass}>
          {fields.map((field) => (
            <li key={field.name} className="py-2.5">
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <span className={cn(monoClass, "text-foreground")}>{field.name}</span>
                <span className="font-mono text-xs text-muted-foreground">{field.type}</span>
                {field.required && (
                  <span className="text-xs text-muted-foreground/70">required</span>
                )}
              </div>
              {field.description && (
                <p className="mt-0.5 text-xs whitespace-pre-wrap text-muted-foreground">
                  {field.description}
                </p>
              )}
              {field.defaultValue !== undefined && (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Default <span className="font-mono">{pretty(field.defaultValue)}</span>
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

function FieldInput({
  field,
  value,
  onChange,
}: {
  field: SchemaField;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = `tool-arg-${field.name}`;
  if (field.kind === "boolean" || field.kind === "enum") {
    const options = field.kind === "boolean" ? ["true", "false"] : (field.options ?? []);
    return (
      <Select
        value={value === "" ? UNSET : value}
        onValueChange={(next) => onChange(next === UNSET ? "" : next)}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue placeholder="Not set" />
        </SelectTrigger>
        <SelectContent>
          {!field.required && <SelectItem value={UNSET}>Not set</SelectItem>}
          {options.map((option) => (
            <SelectItem key={option} value={option}>
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }
  if (field.kind === "number" || field.kind === "integer") {
    return (
      <Input
        id={id}
        inputMode={field.kind === "integer" ? "numeric" : "decimal"}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }
  return (
    <Textarea
      id={id}
      rows={1}
      className={cn("min-h-8", field.kind === "json" && monoClass)}
      placeholder={field.kind === "json" ? field.type : undefined}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

function contentBlocks(content: ToolCallResult["result"]["content"] = []) {
  return content.map((block, position) => ({
    id: `${position}-${block.type}`,
    number: position + 1,
    block,
  }));
}

type ResultTab = "content" | "structured" | "raw";

function CallResultView({ call }: { call: ToolCallResult }) {
  const { result } = call;
  const blocks = contentBlocks(result.content);
  const [tab, setTab] = useState<ResultTab>("content");
  const tabs: { key: ResultTab; label: string }[] = [
    { key: "content", label: "Content" },
    ...(result.structuredContent ? [{ key: "structured" as const, label: "Structured" }] : []),
    { key: "raw", label: "Raw" },
  ];
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <StatusDot tone={result.isError ? "danger" : "success"}>
          {result.isError ? "Tool error" : "Success"}
        </StatusDot>
        <span className="text-xs text-muted-foreground tabular-nums">{call.durationMs} ms</span>
        <PaneTabs
          label="Result view"
          tabs={tabs}
          value={tab}
          onChange={setTab}
          className="justify-end"
        />
      </div>
      {tab === "content" && (
        <div className="space-y-2">
          {blocks.length === 0 && (
            <p className="text-sm text-muted-foreground">The tool returned no content.</p>
          )}
          {blocks.map(({ id, number, block }) =>
            block.type === "text" && block.text !== undefined ? (
              <pre key={id} className={codeBlockClass}>
                {prettyText(block.text)}
              </pre>
            ) : block.type === "image" && block.data && block.mimeType ? (
              <img
                key={id}
                src={`data:${block.mimeType};base64,${block.data}`}
                alt={`Tool result ${number}`}
                className="max-h-96 rounded-lg border border-border"
              />
            ) : (
              <pre key={id} className={codeBlockClass}>
                {pretty(block)}
              </pre>
            ),
          )}
        </div>
      )}
      {tab === "structured" && result.structuredContent && (
        <pre className={codeBlockClass}>{pretty(result.structuredContent)}</pre>
      )}
      {tab === "raw" && <pre className={codeBlockClass}>{pretty(result)}</pre>}
    </div>
  );
}

function Playground({ tool }: { tool: ToolDetail }) {
  const fields = useMemo(() => schemaFields(tool.inputSchema), [tool.inputSchema]);
  const openShape = hasOpenShape(tool.inputSchema);
  const [mode, setMode] = useState<"form" | "json">(fields.length > 0 ? "form" : "json");
  const [values, setValues] = useState<FieldValues>(() => initialValues(fields));
  const [jsonText, setJsonText] = useState(() => pretty(exampleArgs(fields)));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [pendingArgs, setPendingArgs] = useState<Record<string, unknown> | null>(null);
  const [running, setRunning] = useState(false);
  const [call, setCall] = useState<ToolCallResult | null>(null);
  const [callError, setCallError] = useState<string | null>(null);
  const { callTool } = useConnectionMutations();

  const switchMode = (next: "form" | "json") => {
    if (next === "json") {
      const built = buildArgs(fields, values);
      setJsonText(pretty(built.ok ? built.args : exampleArgs(fields)));
      setJsonError(null);
      setMode("json");
    } else if (next === "form") {
      const parsed = parseArgsJson(jsonText);
      if (!parsed.ok) {
        setJsonError(parsed.error);
        return;
      }
      setValues(valuesFromArgs(fields, parsed.args));
      setErrors({});
      setMode("form");
    }
  };

  const execute = async (args: Record<string, unknown>) => {
    setPendingArgs(null);
    setRunning(true);
    setCallError(null);
    try {
      setCall(await callTool.mutateAsync({ id: tool.connection.id, tool: tool.serverName, args }));
    } catch (error) {
      setCall(null);
      setCallError(errorMessage(error, "Call failed"));
    } finally {
      setRunning(false);
    }
  };

  const run = () => {
    let args: Record<string, unknown>;
    if (mode === "form") {
      const built = buildArgs(fields, values);
      if (!built.ok) {
        setErrors(built.errors);
        return;
      }
      setErrors({});
      args = built.args;
    } else {
      const parsed = parseArgsJson(jsonText);
      if (!parsed.ok) {
        setJsonError(parsed.error);
        return;
      }
      setJsonError(null);
      args = parsed.args;
    }
    if (tool.readOnly) void execute(args);
    else setPendingArgs(args);
  };

  const needsAuth = tool.connection.status === "needs_auth";

  const modes: { key: "form" | "json"; label: string }[] = [
    ...(fields.length > 0 ? [{ key: "form" as const, label: "Form" }] : []),
    { key: "json", label: "JSON" },
  ];

  return (
    <Section
      title="Playground"
      actions={
        modes.length > 1 && (
          <PaneTabs label="Arguments as" tabs={modes} value={mode} onChange={switchMode} />
        )
      }
    >
      <div className="space-y-5">
        {mode === "form" ? (
          fields.map((field) => (
            <Field
              key={field.name}
              htmlFor={`tool-arg-${field.name}`}
              label={
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className={monoClass}>{field.name}</span>
                  <span className="font-mono text-xs font-normal text-muted-foreground">
                    {field.type}
                  </span>
                  {field.required && <span className="text-destructive">*</span>}
                </span>
              }
              description={field.description}
            >
              <FieldInput
                field={field}
                value={values[field.name] ?? ""}
                onChange={(value) => setValues((current) => ({ ...current, [field.name]: value }))}
              />
              {errors[field.name] && (
                <p className="text-xs text-destructive">{errors[field.name]}</p>
              )}
            </Field>
          ))
        ) : fields.length === 0 && !openShape ? (
          <p className="text-sm text-muted-foreground">This tool takes no arguments.</p>
        ) : (
          <div className="space-y-1.5">
            <Label htmlFor="tool-args-json">Arguments</Label>
            <Textarea
              id="tool-args-json"
              className={cn(monoClass, "min-h-32")}
              value={jsonText}
              onChange={(event) => setJsonText(event.target.value)}
              aria-invalid={jsonError ? true : undefined}
              spellCheck={false}
            />
            {jsonError && <p className="text-xs text-destructive">{jsonError}</p>}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Button size="sm" onClick={run} disabled={running || needsAuth}>
            {running ? "Running…" : "Run tool"}
          </Button>
          <span className="text-xs text-muted-foreground">
            {needsAuth
              ? `Sign in to ${tool.connection.name} to run tools.`
              : tool.readOnly
                ? `Runs on ${tool.connection.name} as you.`
                : `Runs for real on ${tool.connection.name}; you'll be asked to confirm.`}
          </span>
        </div>

        {callError && <p className="text-sm text-destructive">{callError}</p>}
        {call && <CallResultView call={call} />}
      </div>

      <Dialog open={pendingArgs !== null} onOpenChange={(open) => !open && setPendingArgs(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Run {tool.label}?</DialogTitle>
            <DialogDescription>
              {tool.destructive
                ? `The server marks this tool destructive. It runs for real on ${tool.connection.name}.`
                : `This tool may change data on ${tool.connection.name}. It runs for real.`}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingArgs(null)}>
              Cancel
            </Button>
            <Button
              variant={tool.destructive ? "destructive" : "default"}
              onClick={() => pendingArgs && void execute(pendingArgs)}
            >
              Run
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Section>
  );
}

export function ConnectionToolDetail({ id, tool: serverName }: { id: string; tool: string }) {
  const resource = useConnectionTool(id, serverName);
  const refresh = resource.refresh;
  const tool = resource.status === "ready" ? resource.data : null;
  const setTool = useSetConnectionTool(id, serverName);
  const { updateTool } = useConnectionMutations();
  const [saving, setSaving] = useState(false);

  useEffect(
    () =>
      onConnectionChange((change) => {
        if (change.id === id) void refresh();
      }),
    [id, refresh],
  );

  const toggle = async (enabled: boolean) => {
    if (!tool) return;
    setTool({ ...tool, enabled });
    setSaving(true);
    try {
      setTool(await updateTool.mutateAsync({ id, tool: serverName, input: { enabled } }));
      toast.success(enabled ? "Bots can use this tool" : "Turned off for every bot");
    } catch (error) {
      toast.error(errorMessage(error, "Failed to update tool"));
      await refresh();
    } finally {
      setSaving(false);
    }
  };

  const backTo = `/connections/${id}`;

  if (resource.status === "failed") {
    return (
      <PageLayout title="Tool" backTo={backTo}>
        <ErrorState
          title="Couldn't load tool"
          description={resource.loadError}
          action={
            <Button variant="outline" size="sm" onClick={() => void refresh()}>
              Retry
            </Button>
          }
        />
      </PageLayout>
    );
  }

  if (tool === null) {
    return (
      <PageLayout title="Tool" backTo={backTo}>
        <SkeletonList />
      </PageLayout>
    );
  }

  return (
    <PageLayout
      title={tool.label}
      backTo={backTo}
      actions={
        <div className="flex items-center gap-2">
          <Label htmlFor="tool-enabled" className="text-xs font-normal text-muted-foreground">
            Available to bots
          </Label>
          <Switch
            id="tool-enabled"
            checked={tool.enabled}
            disabled={saving}
            onCheckedChange={(checked) => void toggle(checked)}
          />
        </div>
      }
    >
      <div className="space-y-3">
        <p className="font-mono text-xs break-all text-muted-foreground">{tool.name}</p>
        {tool.description ? (
          <p className="text-sm whitespace-pre-wrap text-foreground">{tool.description}</p>
        ) : (
          <p className="text-sm text-muted-foreground">The server gives no description.</p>
        )}
        {!tool.enabled && (
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-warning">Off for every bot</span>
            <span>. You can still try it in the playground below.</span>
          </p>
        )}
      </div>

      <Section title="Details">
        <dl className={rowsClass}>
          <DetailRow label="Server name">
            <span className="font-mono text-xs break-all">{tool.serverName}</span>
          </DetailRow>
          <DetailRow label="Connection">
            <Link to={backTo} className="hover:underline">
              {tool.connection.name}
            </Link>
          </DetailRow>
          <DetailRow label="Behavior">
            <span className="flex flex-wrap justify-end gap-x-1.5">
              {behaviorBadges(tool).map((badge, position) => (
                <span key={badge} className="flex gap-x-1.5">
                  {position > 0 && <span aria-hidden="true">·</span>}
                  <span>{badge}</span>
                </span>
              ))}
            </span>
          </DetailRow>
        </dl>
      </Section>

      <SchemaSection title="Input" schema={tool.inputSchema} label="arguments" />

      {tool.outputSchema ? (
        <SchemaSection title="Output" schema={tool.outputSchema} label="fields" />
      ) : (
        <Section title="Output">
          <p className="text-sm text-muted-foreground">
            The server declares no output schema; results come back as content blocks.
          </p>
        </Section>
      )}

      <Playground key={tool.serverName} tool={tool} />
    </PageLayout>
  );
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-4 py-2">
      <dt className="shrink-0 text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right text-sm text-foreground">{children}</dd>
    </div>
  );
}
