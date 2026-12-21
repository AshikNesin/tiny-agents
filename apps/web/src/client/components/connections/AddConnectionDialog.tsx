import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogBody,
} from "@groot/ui/dialog";
import { Alert, AlertDescription, AlertTitle } from "@groot/ui/alert";
import { Button } from "@groot/ui/button";
import { Input } from "@groot/ui/input";
import { Label } from "@groot/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@groot/ui/select";
import type {
  Connection,
  ConnectionTestResult,
  ConnectionUpdateBody,
} from "../../../shared/api/connections";
import { connectionAuth } from "../../lib/connection-auth";
import { useConnectionMutations } from "../../queries/connections";
import { useStepUp } from "../vault/StepUp";
import { errorMessage } from "./connection-status";

type AuthMode = "none" | "bearer" | "header" | "oauth";
type WireAuthType = "none" | "header" | "oauth";

const AUTH_OPTIONS: { value: AuthMode; label: string }[] = [
  { value: "none", label: "None" },
  { value: "bearer", label: "API key (Bearer token)" },
  { value: "header", label: "Custom header" },
  { value: "oauth", label: "Sign in (OAuth)" },
];

const EMPTY_FORM = {
  name: "",
  url: "",
  authMode: "none" as AuthMode,
  headerName: "x-api-key",
  secret: "",
  clientId: "",
  clientSecret: "",
};

function transportLabel(transport: string): string {
  return transport === "sse" ? "SSE" : "Streamable HTTP";
}

function isValidConnectionUrl(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

function sameHost(a: string, b: string): boolean {
  try {
    return new URL(a).host === new URL(b).host;
  } catch {
    return false;
  }
}

function isBearerHeader(name: string | null | undefined): boolean {
  return name?.toLowerCase() === "authorization";
}

function authModeOf(connection: Pick<Connection, "authType" | "headerName">): AuthMode {
  if (connection.authType === "header") {
    return isBearerHeader(connection.headerName) ? "bearer" : "header";
  }
  if (connection.authType === "oauth") return "oauth";
  return "none";
}

function wireAuthType(mode: AuthMode): WireAuthType {
  return mode === "bearer" ? "header" : mode;
}

function bearerSecret(value: string): string {
  const token = value
    .trim()
    .replace(/^bearer\s+/i, "")
    .trim();
  return token ? `Bearer ${token}` : "";
}

function headerCredentials(form: typeof EMPTY_FORM): { headerName: string; secret: string } | null {
  if (form.authMode === "bearer") {
    return { headerName: "Authorization", secret: bearerSecret(form.secret) };
  }
  if (form.authMode === "header") {
    return { headerName: form.headerName.trim() || "x-api-key", secret: form.secret };
  }
  return null;
}

function formOf(connection: Connection | null | undefined): typeof EMPTY_FORM {
  if (!connection) return EMPTY_FORM;
  const authMode = authModeOf(connection);
  return {
    ...EMPTY_FORM,
    name: connection.name,
    url: connection.url,
    authMode,
    headerName:
      authMode === "header"
        ? (connection.headerName ?? EMPTY_FORM.headerName)
        : EMPTY_FORM.headerName,
  };
}

function editBody(connection: Connection, form: typeof EMPTY_FORM): ConnectionUpdateBody {
  const name = form.name.trim();
  const url = form.url.trim();
  const nextAuthType = wireAuthType(form.authMode);
  const authChanged = nextAuthType !== connection.authType;
  const creds = headerCredentials(form);
  const headerChanged =
    creds !== null &&
    (authChanged ||
      (form.authMode === "bearer"
        ? !isBearerHeader(connection.headerName)
        : creds.headerName !== connection.headerName));
  return {
    ...(name !== connection.name ? { name } : {}),
    ...(url !== connection.url ? { url } : {}),
    ...(authChanged ? { authType: nextAuthType } : {}),
    ...(headerChanged ? { headerName: creds.headerName } : {}),
    ...(creds && creds.secret ? { secret: creds.secret } : {}),
  };
}

export function AddConnectionDialog({
  open,
  onOpenChange,
  onCreated,
  connection,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (connection: Connection) => void;
  connection?: Connection | null;
}) {
  const editing = connection ?? null;
  const [form, setForm] = useState(() => formOf(editing));
  const [touched, setTouched] = useState({ name: false, url: false, secret: false });
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const mutations = useConnectionMutations();

  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setForm(formOf(editing));
      setTouched({ name: false, url: false, secret: false });
      setTestResult(null);
      setTestError(null);
      setTesting(false);
      setSaving(false);
    }
  }

  const setField = <K extends keyof typeof EMPTY_FORM>(key: K, value: (typeof EMPTY_FORM)[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (key === "authMode") setTouched((prev) => ({ ...prev, secret: false }));
    setTestResult(null);
    setTestError(null);
  };

  const touch = (key: "name" | "url" | "secret") => () =>
    setTouched((prev) => ({ ...prev, [key]: true }));

  const nameValid = form.name.trim().length > 0;
  const urlValid = isValidConnectionUrl(form.url.trim());
  const creds = headerCredentials(form);
  const keepsKey =
    editing !== null &&
    creds !== null &&
    authModeOf(editing) === form.authMode &&
    editing.hasSecret &&
    sameHost(editing.url, form.url.trim());
  const secretValid =
    creds === null || creds.secret.length > 0 || (keepsKey && form.secret.length === 0);
  const showNameError = touched.name && !nameValid;
  const showUrlError = touched.url && !urlValid;
  const showSecretError = touched.secret && !secretValid;
  const canTest = form.authMode !== "oauth";
  const canSave = nameValid && urlValid && secretValid && !saving;

  const test = async () => {
    setTesting(true);
    setTestError(null);
    try {
      setTestResult(
        await mutations.test.mutateAsync({
          url: form.url.trim(),
          ...(creds
            ? {
                headerName: creds.headerName,
                ...(creds.secret ? { secret: creds.secret } : {}),
              }
            : {}),
        }),
      );
    } catch (error) {
      setTestResult(null);
      setTestError(errorMessage(error, "Test failed"));
    } finally {
      setTesting(false);
    }
  };

  const { run } = useStepUp();
  const saveEdit = async (current: Connection) => {
    const body = editBody(current, form);
    const gated = body.url !== undefined || body.secretRef !== undefined;
    const update = () => mutations.update.mutateAsync({ id: current.id, input: body });
    try {
      const saved = gated ? await run(update) : await update();
      if (!saved) return;
      if (body.authType === "oauth") {
        const outcome = await connectionAuth.signIn(saved.id);
        if (outcome.status !== "opened") toast.warning("Saved. Sign in from the connection page");
      } else {
        toast.success("Connection saved");
      }
      onCreated(saved);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to save connection"));
    } finally {
      setSaving(false);
    }
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!canSave) {
      setTouched({ name: true, url: true, secret: true });
      return;
    }
    setSaving(true);
    if (editing) {
      void saveEdit(editing);
      return;
    }
    const created = mutations.create.mutateAsync({
      name: form.name.trim(),
      url: form.url.trim(),
      authType: wireAuthType(form.authMode),
      ...(creds ? { headerName: creds.headerName, secret: creds.secret } : {}),
      ...(form.authMode === "oauth" && form.clientId.trim()
        ? {
            clientId: form.clientId.trim(),
            ...(form.clientSecret ? { clientSecret: form.clientSecret } : {}),
          }
        : {}),
    });
    const signIn =
      form.authMode === "oauth"
        ? connectionAuth.signIn(created.then((connection) => connection.id))
        : undefined;
    void (async () => {
      try {
        const connection = await created;
        const outcome = await signIn;
        if (outcome && outcome.status !== "opened") {
          toast.warning("Added. Finish sign-in on the connection page");
        } else {
          toast.success("Connection added");
        }
        onCreated(connection);
      } catch (error) {
        toast.error(errorMessage(error, "Failed to add connection"));
      } finally {
        setSaving(false);
      }
    })();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${editing.name}` : "Add connection"}</DialogTitle>
          <DialogDescription>
            {editing
              ? "Fix the address or how it signs in. It reconnects when you save."
              : "Connect a remote MCP server for your bots."}
          </DialogDescription>
        </DialogHeader>
        <form noValidate className="contents" onSubmit={save}>
          <DialogBody>
            <div className="space-y-5">
              <div className="space-y-1.5">
                <Label htmlFor="connection-name">Name</Label>
                <Input
                  id="connection-name"
                  value={form.name}
                  maxLength={60}
                  placeholder="e.g. GitHub"
                  aria-invalid={showNameError}
                  onBlur={touch("name")}
                  onChange={(e) => setField("name", e.target.value)}
                />
                {showNameError && <p className="text-xs text-destructive">Enter a name</p>}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="connection-url">URL</Label>
                <Input
                  id="connection-url"
                  type="url"
                  value={form.url}
                  maxLength={2000}
                  placeholder="https://example.com/mcp"
                  aria-invalid={showUrlError}
                  onBlur={touch("url")}
                  onChange={(e) => setField("url", e.target.value)}
                />
                {showUrlError && (
                  <p className="text-xs text-destructive">Enter a valid https:// URL</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label>Authentication</Label>
                <Select
                  value={form.authMode}
                  onValueChange={(v) => setField("authMode", v as AuthMode)}
                >
                  <SelectTrigger className="w-full" aria-label="Authentication type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent position="popper" className="max-h-72">
                    {AUTH_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {form.authMode === "bearer" && (
                <div className="space-y-1.5">
                  <Label htmlFor="connection-secret">API key</Label>
                  <Input
                    id="connection-secret"
                    type="password"
                    value={form.secret}
                    maxLength={8000}
                    autoComplete="new-password"
                    placeholder={
                      keepsKey ? "Leave blank to keep the saved key" : "Paste your API key"
                    }
                    aria-invalid={showSecretError}
                    onBlur={touch("secret")}
                    onChange={(e) => setField("secret", e.target.value)}
                  />
                  {showSecretError ? (
                    <p className="text-xs text-destructive">Enter an API key</p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Sent as Authorization: Bearer &lt;key&gt;.
                    </p>
                  )}
                </div>
              )}
              {form.authMode === "header" && (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="connection-header-name">Header name</Label>
                    <Input
                      id="connection-header-name"
                      value={form.headerName}
                      maxLength={100}
                      autoComplete="off"
                      onChange={(e) => setField("headerName", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="connection-secret">Secret</Label>
                    <Input
                      id="connection-secret"
                      type="password"
                      value={form.secret}
                      maxLength={8000}
                      autoComplete="new-password"
                      placeholder={keepsKey ? "Leave blank to keep the saved key" : undefined}
                      aria-invalid={showSecretError}
                      onBlur={touch("secret")}
                      onChange={(e) => setField("secret", e.target.value)}
                    />
                    {showSecretError && (
                      <p className="text-xs text-destructive">Enter the header value to send</p>
                    )}
                  </div>
                </>
              )}
              {form.authMode === "oauth" && !editing && (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="connection-client-id">Client ID</Label>
                    <Input
                      id="connection-client-id"
                      value={form.clientId}
                      maxLength={500}
                      autoComplete="off"
                      onChange={(e) => setField("clientId", e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="connection-client-secret">Client secret</Label>
                    <Input
                      id="connection-client-secret"
                      type="password"
                      value={form.clientSecret}
                      maxLength={2000}
                      autoComplete="new-password"
                      onChange={(e) => setField("clientSecret", e.target.value)}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Only if the server requires a pre-registered app.
                  </p>
                </>
              )}
              {testError && (
                <Alert variant="destructive">
                  <AlertTitle>Test failed</AlertTitle>
                  <AlertDescription>{testError}</AlertDescription>
                </Alert>
              )}
              {testResult && (
                <div className="space-y-1.5 rounded-lg bg-muted/50 p-3">
                  <p className="text-xs font-medium text-foreground">
                    {transportLabel(testResult.transport)} ·{" "}
                    {testResult.tools.length === 1
                      ? "1 tool found"
                      : `${testResult.tools.length} tools found`}
                  </p>
                  {testResult.tools.length > 0 && (
                    <ul className="space-y-0.5">
                      {testResult.tools.slice(0, 8).map((tool, index) => (
                        <li
                          key={`${tool.label}-${index}`}
                          className="truncate text-xs text-muted-foreground"
                        >
                          {tool.label}
                          {tool.readOnly ? " · read-only" : ""}
                        </li>
                      ))}
                      {testResult.tools.length > 8 && (
                        <li className="text-xs text-muted-foreground">
                          +{testResult.tools.length - 8} more
                        </li>
                      )}
                    </ul>
                  )}
                </div>
              )}
            </div>
          </DialogBody>

          <DialogFooter
            start={
              canTest ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void test()}
                  disabled={!urlValid || testing || saving}
                >
                  {testing ? "Testing…" : "Test connection"}
                </Button>
              ) : (
                <span className="text-xs text-muted-foreground">
                  Sign-in (OAuth) is tested after saving
                </span>
              )
            }
          >
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
