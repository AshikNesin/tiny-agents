import {
  createLocalSandboxConnection,
  type LocalSandboxExplanation,
  type LocalSandboxOptions,
} from "./local/local-runtime";
import type { SandboxConnection } from "./ssh/sandbox-connection";

export type SandboxRuntimeExplanation =
  | LocalSandboxExplanation
  | { kind: "ssh"; host: string };

export interface SandboxRuntime {
  readonly kind: "local" | "ssh";
  readonly connection: SandboxConnection;
  explain(): SandboxRuntimeExplanation;
  close(): void;
}

export function sshRuntime(connection: SandboxConnection): SandboxRuntime {
  return {
    kind: "ssh",
    connection,
    explain: () => ({ kind: "ssh", host: connection.host }),
    close: () => connection.close(),
  };
}

export function localRuntime(options: LocalSandboxOptions): SandboxRuntime {
  const connection = createLocalSandboxConnection(options);
  return {
    kind: "local",
    connection,
    explain: () => connection.explain(),
    close: () => connection.close(),
  };
}
