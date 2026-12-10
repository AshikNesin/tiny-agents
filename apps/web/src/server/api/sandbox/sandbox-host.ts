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
import { checkPlaceSettings, chosenPlaceId, placeSettings } from "../options/place-settings";
import type { AppSandboxPlace } from "./sandbox-place";

const DEFAULT_PLACE = "ssh";

export function sandboxPlaceId(env: AppEnv = appEnv()): string {
  return chosenPlaceId("sandbox", env) || DEFAULT_PLACE;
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
  const place = chosenPlace(env);
  return (place && place.publicKey?.(placeSettings(place, env))) ?? null;
}

export function sandboxEditorTarget(env: AppEnv = appEnv()): EditorSshTarget | null {
  if (!featureOn("sandbox")) return null;
  const place = chosenPlace(env);
  return (place && place.editor?.(placeSettings(place, env))) ?? null;
}

export function prepareSandboxPlaces(
  env: AppEnv = appEnv(),
  places: Places = pluginSandboxPlaces(),
): void {
  checkPlaceSettings({ sandbox: places });
  const place = chosenPlace(env, places);
  place?.prepare?.(placeSettings(place, env));
}

export function sandboxSetupHint(
  env: AppEnv = appEnv(),
  places: Places = pluginSandboxPlaces(),
): string | undefined {
  if (!featureOn("sandbox")) return "Turn on Sandbox in Settings → Features.";
  const place = chosenPlace(env, places);
  return place?.setupHint(placeSettings(place, env));
}

export function sandboxConfigured(
  env: AppEnv = appEnv(),
  places: Places = pluginSandboxPlaces(),
): boolean {
  return sandboxSetupHint(env, places) === undefined;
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
  const target = place.target({ ...placeSettings(place, env), hostKeys: sandboxHostKeys() });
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
    connection = target.connection ? target.connection() : createSandboxConnection(target.machine);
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
