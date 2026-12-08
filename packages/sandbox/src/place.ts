import type { HostKeyStore } from "@tiny-agents/sandbox-sdk/ssh";
import type { SandboxMachine } from "@tiny-agents/sandbox-sdk/ssh";

export interface PlaceField {
  secret?: true;
  problem?: (value: string) => string | undefined;
  label: string;
  hint: string;
  placeholder?: string;
}

export interface PlaceInput<Key extends string, Env> {
  env: Env;
  hostKeys: HostKeyStore;
  setting(key: Key): string | undefined;
}

export interface SandboxTarget {
  key: string;
  machine: SandboxMachine;
}

export interface PlaceEditorTarget {
  host: string | null;
  user: string | null;
  port: number | null;
  keyFile: string | null;
}

export interface SandboxPlace<
  Key extends string = string,
  Env = unknown,
  Field extends PlaceField = PlaceField,
> {
  id: string;
  label: string;
  note?: string;
  inSettings: boolean;
  options?: Readonly<Record<Key, Field>>;
  target(input: PlaceInput<Key, Env>): SandboxTarget | undefined;
  configured(env: Env): boolean;
  publicKey?(env: Env): string | null;
  editor?(env: Env): PlaceEditorTarget | null;
  prepare?(env: Env): void;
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
