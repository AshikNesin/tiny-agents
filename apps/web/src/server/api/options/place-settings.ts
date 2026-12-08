import { Boom } from "@groot/core/errors";
import type { PlaceSettings } from "@tiny-agents/sandbox";
import { isOptionKey, type OptionView, type PlaceSocket } from "../../../shared/api/options";
import { appEnv, type AppEnv } from "../../env";
import { pluginBrowserPlaces, pluginSandboxPlaces } from "../../plugins";
import {
  hasStoredOption,
  readSetting,
  saveSetting,
  settingView,
  type EnvName,
  type OptionDef,
  type PlaceOption,
  type PlaceOptionDef,
  type Restart,
} from "./options";

export interface SettingsPlace {
  id: string;
  inSettings?: boolean;
  options?: Readonly<Record<string, PlaceOptionDef>>;
}

interface Socket {
  provider: string;
  env: EnvName;
  places: () => readonly SettingsPlace[];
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

export type PlacesBySocket = Partial<Record<PlaceSocket, readonly SettingsPlace[]>>;

function placesOf(socket: PlaceSocket, given: PlacesBySocket): readonly SettingsPlace[] {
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

function providerDefs(given: PlacesBySocket): Map<string, OptionDef> {
  return new Map(
    SOCKET_NAMES.map((socket) => [SOCKETS[socket].provider, providerDef(socket, given)]),
  );
}

export function placeSettingDefs(given: PlacesBySocket = {}): Map<string, OptionDef> {
  return new Map<string, OptionDef>([...providerDefs(given), ...placeOptions(given)]);
}

export function placeSettingRestarts(key: string): readonly Restart[] | undefined {
  const socket =
    SOCKET_NAMES.find((name) => SOCKETS[name].provider === key) ??
    placeOptions({}).get(key)?.socket;
  return socket && SOCKETS[socket].restarts;
}

export function chosenPlaceId(socket: PlaceSocket, env: AppEnv = appEnv()): string | undefined {
  return readSetting(SOCKETS[socket].provider, providerDef(socket), env);
}

export function placeSetting(place: SettingsPlace, env: AppEnv) {
  const options = place.options ?? {};
  return (key: string): string | undefined => {
    const def = options[key];
    return def && readSetting(key, def, env);
  };
}

export function placeSettings(place: SettingsPlace, env: AppEnv): PlaceSettings<string, AppEnv> {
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
  const def = placeSettingDefs().get(key);
  if (!def) throw Boom.notFound(`No setting named ${key}`);
  saveSetting(key, def, raw, env);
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
