import { Boom } from "@groot/core/errors";
import type { PlaceSettings } from "@tiny-agents/sandbox";
import { isOptionKey, type OptionView, type PlaceSocket } from "../../../shared/api/options";
import { appEnv, type AppEnv } from "../../env";
import { pluginBrowserPlaces, pluginSandboxPlaces } from "../../plugins";
import {
  coreOptionDef,
  hasStoredOption,
  readSetting,
  resealOptions,
  saveSetting,
  settingView,
  type EnvName,
  type OptionDef,
  type PlaceOption,
  type PlaceOptionDef,
  type Restart,
} from "./options";
import { workerOptionDef } from "./worker-settings";

export interface SettingsOwner {
  id: string;
  inSettings?: boolean;
  options?: Readonly<Record<string, PlaceOptionDef>>;
}

interface Socket {
  provider: string;
  env: EnvName;
  places: () => readonly SettingsOwner[];
  restarts: readonly Restart[];
}

const SOCKETS: Record<PlaceSocket, Socket> = {
  sandbox: {
    provider: "sandboxProvider",
    env: "SANDBOX_PROVIDER",
    places: () => pluginSandboxPlaces(),
    restarts: ["sandbox", "browser", "computer", "capabilities"],
  },
  browser: {
    provider: "browserProvider",
    env: "BROWSER_PROVIDER",
    places: () => pluginBrowserPlaces(),
    restarts: ["browser"],
  },
};

const SOCKET_NAMES = Object.keys(SOCKETS) as PlaceSocket[];

export type PlacesBySocket = Partial<Record<PlaceSocket, readonly SettingsOwner[]>>;

function placesOf(socket: PlaceSocket, given: PlacesBySocket): readonly SettingsOwner[] {
  return given[socket] ?? SOCKETS[socket].places();
}

function providerDef(socket: PlaceSocket, given: PlacesBySocket = {}): OptionDef {
  return {
    env: SOCKETS[socket].env,
    problem: (value) => {
      const offered = placesOf(socket, given).filter((place) => place.inSettings !== false);
      return offered.some((place) => place.id === value)
        ? undefined
        : `"${value}" is not a place the ${socket} runs here: ${offered.map((place) => place.id).join(" or ")}.`;
    },
  };
}

const isProvider = (key: string) => SOCKET_NAMES.some((socket) => SOCKETS[socket].provider === key);

function placeOptions(given: PlacesBySocket): Map<string, PlaceOption> {
  const found = new Map<string, PlaceOption>();
  for (const socket of SOCKET_NAMES) {
    for (const place of placesOf(socket, given)) {
      for (const [key, def] of Object.entries(place.options ?? {})) {
        const taken = found.get(key);
        const owner = taken
          ? taken.socket === socket
            ? taken.place
            : `a ${taken.socket} place`
          : isOptionKey(key) || isProvider(key)
            ? "the core"
            : undefined;
        if (owner) {
          throw new Error(
            `The ${socket} place ${place.id} declares the setting ${key}, which ${owner} already has. Give it another name.`,
          );
        }
        found.set(key, { ...def, place: place.id, socket });
      }
    }
  }
  return found;
}

interface SocketSetting {
  def: OptionDef;
  socket: PlaceSocket;
}

function placeSettingDefs(): Map<string, SocketSetting> {
  const providers = SOCKET_NAMES.map((socket): [string, SocketSetting] => [
    SOCKETS[socket].provider,
    { def: providerDef(socket), socket },
  ]);
  const options = [...placeOptions({})].map(([key, def]): [string, SocketSetting] => [
    key,
    { def, socket: def.socket },
  ]);
  return new Map([...providers, ...options]);
}

export function checkPlaceSettings(given: PlacesBySocket = {}): void {
  placeOptions(given);
}

export interface SettingDef {
  def: OptionDef;
  restarts: readonly Restart[];
}

export function settingDef(key: string): SettingDef | undefined {
  const core = coreOptionDef(key);
  if (core) return { def: core, restarts: core.restarts };
  const place = placeSettingDefs().get(key);
  if (place) return { def: place.def, restarts: SOCKETS[place.socket].restarts };
  const worker = workerOptionDef(key);
  return worker && { def: worker, restarts: ["codeWorkers", "capabilities"] };
}

export function resealSettings(): ReturnType<typeof resealOptions> {
  return resealOptions((key) => settingDef(key)?.def);
}

export function chosenPlaceId(socket: PlaceSocket, env: AppEnv = appEnv()): string | undefined {
  return readSetting(SOCKETS[socket].provider, providerDef(socket), env);
}

export function placeSetting(place: SettingsOwner, env: AppEnv) {
  const options = place.options ?? {};
  return (key: string): string | undefined => {
    const def = options[key];
    return def && readSetting(key, def, env);
  };
}

export function placeSettings(place: SettingsOwner, env: AppEnv): PlaceSettings<string, AppEnv> {
  const options = place.options ?? {};
  return {
    env,
    setting: placeSetting(place, env),
    stored: (key) => Object.hasOwn(options, key) && hasStoredOption(key),
    save(key, value) {
      const def = options[key];
      if (!def) throw new Error(`The ${place.id} place has no setting named ${key}.`);
      saveSetting(key, def, value, env);
    },
  };
}

export function savePlaceSetting(key: string, raw: string, env: AppEnv = appEnv()): void {
  const found = placeSettingDefs().get(key);
  if (!found) throw Boom.notFound(`No setting named ${key}`);
  saveSetting(key, found.def, raw, env);
}

export function placeSettingViews(env: AppEnv = appEnv()): OptionView[] {
  const options = [...placeOptions({})];
  return SOCKET_NAMES.flatMap((socket) => [
    settingView(SOCKETS[socket].provider, providerDef(socket), env),
    ...options
      .filter(([, field]) => field.socket === socket)
      .map(([key, field]) => settingView(key, field, env, field)),
  ]);
}
