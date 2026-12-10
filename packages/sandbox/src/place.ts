import type { HostKeyStore } from "@tiny-agents/sandbox-sdk/ssh";
import type { SandboxConnection, SandboxMachine } from "@tiny-agents/sandbox-sdk/ssh";

export interface PlaceField {
  secret?: true;
  problem?: (value: string) => string | undefined;
  label: string;
  hint: string;
  placeholder?: string;
}

export interface PlaceSettings<Key extends string, Env> {
  env: Env;
  setting(key: Key): string | undefined;
  stored(key: Key): boolean;
  save(key: Key, value: string): void;
}

export interface PlaceInput<Key extends string, Env> extends PlaceSettings<Key, Env> {
  hostKeys: HostKeyStore;
}

export type SandboxTarget =
  | { key: string; machine: SandboxMachine; connection?: undefined }
  | { key: string; connection: () => SandboxConnection; machine?: undefined };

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
  setupHint(input: PlaceSettings<Key, Env>): string | undefined;
  publicKey?(input: PlaceSettings<Key, Env>): string | null;
  editor?(input: PlaceSettings<Key, Env>): PlaceEditorTarget | null;
  prepare?(input: PlaceSettings<Key, Env>): void;
}

export interface SettingsPlace<
  Key extends string,
  Env,
  Field extends PlaceField,
  Settings,
> extends Omit<SandboxPlace<Key, Env, Field>, "target" | "setupHint"> {
  settings(input: PlaceSettings<Key, Env>): Settings;
  machine(settings: Settings, input: PlaceInput<Key, Env>): SandboxMachine;
}

export function misconfiguredMachine(label: string, error: Error): SandboxMachine {
  return {
    label,
    ready: () => Promise.reject(error),
    dial: () => Promise.reject(error),
  };
}

export function settingsPlace<
  Key extends string,
  Env,
  Field extends PlaceField = PlaceField,
  Settings = unknown,
>(spec: SettingsPlace<Key, Env, Field, Settings>): SandboxPlace<Key, Env, Field> {
  const { settings, machine, ...place } = spec;
  const read = (input: PlaceSettings<Key, Env>): Settings | Error => {
    try {
      return settings(input);
    } catch (error) {
      if (error instanceof Error) return error;
      throw error;
    }
  };
  return {
    ...place,
    target(input) {
      const found = read(input);
      if (found instanceof Error) {
        return {
          key: JSON.stringify(found.message),
          machine: misconfiguredMachine(place.id, found),
        };
      }
      return { key: JSON.stringify(found), machine: machine(found, input) };
    },
    setupHint(input) {
      const found = read(input);
      return found instanceof Error ? found.message : undefined;
    },
  };
}
