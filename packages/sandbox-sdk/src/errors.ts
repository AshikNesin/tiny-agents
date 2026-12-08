import { HostKeyChangedError } from "@tiny-agents/sandbox";

export type SandboxErrorCode =
  | "unreachable"
  | "host_key_changed"
  | "closed"
  | "invalid_argument"
  | "file_not_found"
  | "file_too_large"
  | "edit_not_found"
  | "edit_not_unique"
  | "failed";

const RETRYABLE: ReadonlySet<SandboxErrorCode> = new Set(["unreachable"]);

export class SandboxError extends Error {
  readonly retryable: boolean;

  constructor(
    readonly code: SandboxErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "SandboxError";
    this.retryable = RETRYABLE.has(code);
  }
}

export function asSandboxError(error: unknown): SandboxError {
  if (error instanceof SandboxError) return error;
  if (error instanceof HostKeyChangedError) {
    return new SandboxError("host_key_changed", error.message, { cause: error });
  }
  const message = error instanceof Error ? error.message : String(error);
  return new SandboxError("unreachable", message, { cause: error });
}
