import { ApiError } from "@groot/shell/lib/api";
import { terminalEndpoints, type TerminalCloseBlocked } from "../contract";
import { client } from "../../../client/lib/endpoint-client";
import { serverMessage } from "../../../client/lib/errors";

export const terminalApi = client(terminalEndpoints);

export function closeBlockedReason(error: unknown): TerminalCloseBlocked | null {
  if (!(error instanceof ApiError)) return null;
  if (error.status !== 409) return null;
  const message = serverMessage(error);
  if (!message) return null;
  const details = error.details as { process?: unknown } | undefined;
  const processName = typeof details?.process === "string" ? details.process : undefined;
  return { message, process: processName };
}
