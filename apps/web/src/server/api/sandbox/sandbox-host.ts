import { createNamespaceKv } from "@groot/core/kv";
import {
  createMemoryHostKeyStore,
  createSandboxConnection,
  misconfiguredMachine,
  type HostKeyStore,
  type SandboxConnection,
  type SandboxTarget,
} from "@tiny-agents/sandbox";
import type { EditorSshTarget } from "../../../shared/api/code";
import { appEnv, type AppEnv } from "../../env";
import { app } from "../../app-root";
import { featureOn } from "../options/features";
import { pluginSandboxPlaces } from "../../plugins";
import { sandboxProviderSetting, sandboxSettingDefs } from "./sandbox-settings";
import { readSetting } from "../options/options";
import type { AppSandboxPlace } from "./sandbox-place";

const DEFAULT_PLACE = "ssh";

export function sandboxPlaceId(env: AppEnv = appEnv()): string {
  return sandboxProviderSetting(env) || DEFAULT_PLACE;
}

type Places = readonly AppSandboxPlace[];

function chosenPlace(
  env: AppEnv,
  places: Places = pluginSandboxPlaces(),
): AppSandboxPlace | undefined {
  const id = sandboxPlaceId(env);
  return places.find((place) => place.id === id);
}

export function sandboxHostKeys(): HostKeyStore {
  const root = app();
  if (root.sandboxHostKeys) return root.sandboxHostKeys;
  try {
    const kv = createNamespaceKv("SANDBOX");
    root.sandboxHostKeys = {
      async get(host) {
        return (await kv.get<string>(host)) ?? undefined;
      },
      async set(host, hash) {
        await kv.set(host, hash);
      },
    };
  } catch {
    root.sandboxHostKeys = createMemoryHostKeyStore();
  }
  return root.sandboxHostKeys;
}

export function sandboxPublicKey(env: AppEnv = appEnv()): string | null {
  return chosenPlace(env)?.publicKey?.(env) ?? null;
}

export function sandboxEditorTarget(env: AppEnv = appEnv()): EditorSshTarget | null {
  if (!featureOn("sandbox")) return null;
  return chosenPlace(env)?.editor?.(env) ?? null;
}

export function prepareSandboxPlaces(
  env: AppEnv = appEnv(),
  places: Places = pluginSandboxPlaces(),
): void {
  sandboxSettingDefs(places);
  chosenPlace(env, places)?.prepare?.(env);
}

export function sandboxConfigured(
  env: AppEnv = appEnv(),
  places: Places = pluginSandboxPlaces(),
): boolean {
  if (!featureOn("sandbox")) return false;
  const place = chosenPlace(env, places);
  return place ? place.configured(env) : true;
}

function sandboxTarget(env: AppEnv, places: Places): SandboxTarget | undefined {
  if (!featureOn("sandbox")) return undefined;
  const place = chosenPlace(env, places);
  if (!place) {
    const id = sandboxPlaceId(env);
    const error = new Error(
      `The sandbox runs on "${id}", which no plugin here offers. Choose where it runs in Settings → Features → Sandbox.`,
    );
    return {
      key: JSON.stringify(["missing", id]),
      machine: misconfiguredMachine(id, error),
    };
  }
  const options = place.options ?? {};
  const setting = (key: string) => {
    const def = options[key];
    return def && readSetting(key, def, env);
  };
  const target = place.target({ env, hostKeys: sandboxHostKeys(), setting });
  return target && { ...target, key: JSON.stringify([place.id, target.key]) };
}

export function sandboxConnection(
  env: AppEnv = appEnv(),
  places: Places = pluginSandboxPlaces(),
): SandboxConnection | undefined {
  const connections = app().sandboxConnections;
  const target = sandboxTarget(env, places);
  if (!target) return undefined;
  let connection = connections.get(target.key);
  if (!connection) {
    connection = createSandboxConnection(target.machine);
    connections.set(target.key, connection);
  }
  return connection;
}

export function closeSandboxConnections(): void {
  const connections = app().sandboxConnections;
  for (const connection of connections.values()) connection.close();
  connections.clear();
}

export function resetSandboxHostKeysForTests(): void {
  app().sandboxHostKeys = undefined;
  app().sandboxKeyFiles.clear();
  closeSandboxConnections();
}
