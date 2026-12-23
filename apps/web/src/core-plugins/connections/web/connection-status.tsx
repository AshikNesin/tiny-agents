import type { Connection, ConnectionStatus } from "../contract";
import type { StatusLabels } from "../../../shared/machines/status-label";
import { StatusDot } from "../../../client/components/library";

const CONNECTION_STATUS_LABELS: StatusLabels<ConnectionStatus> = {
  connected: { label: "Connected", tone: "success" },
  connecting: { label: "Connecting", tone: "neutral" },
  error: { label: "Error", tone: "danger" },
  needs_auth: { label: "Needs sign-in", tone: "warning" },
};

export function ConnectionStatusBadge({ status }: { status: ConnectionStatus }) {
  const { label, tone } = CONNECTION_STATUS_LABELS[status];
  return <StatusDot tone={tone}>{label}</StatusDot>;
}

export function needsAttention(status: ConnectionStatus): boolean {
  return status === "needs_auth" || status === "error";
}

export function authDescription(connection: Pick<Connection, "authType" | "headerName">): string {
  if (connection.authType === "header") {
    if (connection.headerName?.toLowerCase() === "authorization") {
      return "API key (Bearer token)";
    }
    return `Custom header (${connection.headerName ?? "x-api-key"})`;
  }
  if (connection.authType === "oauth") return "Sign in (OAuth)";
  return "No authentication";
}

export { errorMessage } from "../../../client/lib/errors";

type ConnectionFix = "sign-in" | "edit" | "reconnect";

export interface ConnectionProblem {
  title: string;
  reason: string;
  fix: ConnectionFix;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function connectionProblem(
  connection: Pick<Connection, "status" | "error" | "url" | "authType">,
): ConnectionProblem | null {
  if (connection.status === "needs_auth") {
    return { title: "Sign in to use this server", reason: "Needs sign-in", fix: "sign-in" };
  }
  if (connection.status !== "error") return null;
  const raw = connection.error ?? "";
  if (/\b(401|403)\b|unauthori[sz]ed|forbidden/i.test(raw)) {
    return connection.authType === "header"
      ? { title: "The server turned down the key", reason: "Key not accepted", fix: "edit" }
      : { title: "This server wants you to sign in", reason: "Wants sign-in", fix: "sign-in" };
  }
  if (
    /bad port|fetch failed|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|getaddrinfo|timed? ?out|\b404\b|invalid url/i.test(
      raw,
    )
  ) {
    const host = hostOf(connection.url);
    return {
      title: `Can't reach ${host}. Check the address`,
      reason: `Can't reach ${host}`,
      fix: "edit",
    };
  }
  return { title: "The server didn't answer properly", reason: "Not answering", fix: "reconnect" };
}
