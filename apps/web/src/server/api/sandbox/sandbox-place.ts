import type { HostKeyStore, SandboxMachine } from "@tiny-agents/sandbox";
import type { EditorSshTarget } from "../../../shared/api/code";
import type { AppEnv } from "../../env";
import type { PlaceOptionDef } from "../options/options";

interface PlaceInput {
  env: AppEnv;
  hostKeys: HostKeyStore;
}

export interface SandboxTarget {
  key: string;
  machine: SandboxMachine;
}

export interface SandboxPlace<Key extends string = string> {
  id: string;
  label: string;
  note?: string;
  inSettings: boolean;
  options?: Readonly<Record<Key, PlaceOptionDef>>;
  target(input: PlaceInput): SandboxTarget | undefined;
  configured(env: AppEnv): boolean;
  publicKey?(env: AppEnv): string | null;
  editor?(env: AppEnv): EditorSshTarget | null;
  prepare?(env: AppEnv): void;
}

export function misconfiguredMachine(label: string, error: Error): SandboxMachine {
  return {
    label,
    ready: () => Promise.reject(error),
    dial: () => Promise.reject(error),
  };
}

export function settingsOrProblem<T>(read: () => T): T | Error {
  try {
    return read();
  } catch (error) {
    if (error instanceof Error) return error;
    throw error;
  }
}
