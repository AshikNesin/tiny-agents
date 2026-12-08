import { Boom } from "@groot/core/errors";
import { isOptionKey, type OptionView } from "../../../shared/api/options";
import { appEnv, type AppEnv } from "../../env";
import { pluginSandboxPlaces } from "../../plugins";
import type { AppSandboxPlace } from "./sandbox-place";
import {
  readSetting,
  saveSetting,
  settingView,
  type OptionDef,
  type PlaceOption,
} from "../options/options";

const PROVIDER = "sandboxProvider";

const providerDef: OptionDef = {
  env: "SANDBOX_PROVIDER",
  problem: (value) => {
    const places = pluginSandboxPlaces().filter((place) => place.inSettings);
    return places.some((place) => place.id === value)
      ? undefined
      : `"${value}" is not a place the sandbox runs here: ${places.map((place) => place.id).join(" or ")}.`;
  },
};

function placeOptions(places: readonly AppSandboxPlace[]): Map<string, PlaceOption> {
  const found = new Map<string, PlaceOption>();
  for (const place of places) {
    for (const [key, def] of Object.entries(place.options ?? {})) {
      const owner =
        found.get(key)?.place ?? (isOptionKey(key) || key === PROVIDER ? "the core" : undefined);
      if (owner) {
        throw new Error(
          `The sandbox place ${place.id} declares the setting ${key}, which ${owner} already has. Give it another name.`,
        );
      }
      found.set(key, { ...def, place: place.id, socket: "sandbox" });
    }
  }
  return found;
}

export function sandboxSettingDefs(
  places: readonly AppSandboxPlace[] = pluginSandboxPlaces(),
): Map<string, OptionDef> {
  return new Map<string, OptionDef>([[PROVIDER, providerDef], ...placeOptions(places)]);
}

export function isSandboxSetting(key: string): boolean {
  return sandboxSettingDefs().has(key);
}

export function sandboxProviderSetting(env: AppEnv = appEnv()): string | undefined {
  return readSetting(PROVIDER, providerDef, env);
}

export function saveSandboxSetting(key: string, raw: string, env: AppEnv = appEnv()): void {
  const def = sandboxSettingDefs().get(key);
  if (!def) throw Boom.notFound(`No setting named ${key}`);
  saveSetting(key, def, raw, env);
}

export function sandboxSettingViews(env: AppEnv = appEnv()): OptionView[] {
  return [
    settingView(PROVIDER, providerDef, env),
    ...[...placeOptions(pluginSandboxPlaces())].map(([key, field]) =>
      settingView(key, field, env, field),
    ),
  ];
}
