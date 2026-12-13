import { ApiError } from "@groot/shell/lib/api";
import { terminalEndpoints, type TerminalCloseBlocked } from "../../shared/api/terminal";
import { client } from "./endpoint-client";
import { serverMessage } from "./errors";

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
