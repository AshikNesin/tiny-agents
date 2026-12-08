import { Boom } from "@groot/core/errors";
import { isOptionKey, type OptionView } from "../../../shared/api/options";
import { appEnv, type AppEnv } from "../../env";
import { pluginBrowserPlaces } from "../../plugins";
import type { AppBrowserPlace } from "./browser-place";
import {
  readSetting,
  saveSetting,
  settingView,
  type OptionDef,
  type PlaceOption,
} from "../options/options";
import { sandboxSettingDefs } from "../sandbox/sandbox-settings";

const PROVIDER = "browserProvider";

const providerDef: OptionDef = {
  env: "BROWSER_PROVIDER",
  problem: (value) => {
    const places = pluginBrowserPlaces();
    return places.some((place) => place.id === value)
      ? undefined
      : `"${value}" is not a place the browser runs here: ${places.map((place) => place.id).join(" or ")}.`;
  },
};

function placeOptions(places: readonly AppBrowserPlace[]): Map<string, PlaceOption> {
  const sandboxKeys = sandboxSettingDefs();
  const found = new Map<string, PlaceOption>();
  for (const place of places) {
    for (const [key, def] of Object.entries(place.options ?? {})) {
      const owner =
        found.get(key)?.place ??
        (isOptionKey(key) || key === PROVIDER
          ? "the core"
          : sandboxKeys.has(key)
            ? "a sandbox place"
            : undefined);
      if (owner) {
        throw new Error(
          `The browser place ${place.id} declares the setting ${key}, which ${owner} already has. Give it another name.`,
        );
      }
      found.set(key, { ...def, place: place.id, socket: "browser" });
    }
  }
  return found;
}

export function browserSettingDefs(
  places: readonly AppBrowserPlace[] = pluginBrowserPlaces(),
): Map<string, OptionDef> {
  return new Map<string, OptionDef>([[PROVIDER, providerDef], ...placeOptions(places)]);
}

export function isBrowserSetting(key: string): boolean {
  return browserSettingDefs().has(key);
}

export function browserProviderSetting(env: AppEnv = appEnv()): string | undefined {
  return readSetting(PROVIDER, providerDef, env);
}

export function browserPlaceSetting(place: AppBrowserPlace, env: AppEnv) {
  const options = place.options ?? {};
  return (key: string): string | undefined => {
    const def = options[key];
    return def && readSetting(key, def, env);
  };
}

export function saveBrowserSetting(key: string, raw: string, env: AppEnv = appEnv()): void {
  const def = browserSettingDefs().get(key);
  if (!def) throw Boom.notFound(`No setting named ${key}`);
  saveSetting(key, def, raw, env);
}

export function browserSettingViews(env: AppEnv = appEnv()): OptionView[] {
  return [
    settingView(PROVIDER, providerDef, env),
    ...[...placeOptions(pluginBrowserPlaces())].map(([key, field]) =>
      settingView(key, field, env, field),
    ),
  ];
}
