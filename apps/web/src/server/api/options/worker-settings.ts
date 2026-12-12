import type { OptionView } from "../../../shared/api/options";
import { isOptionKey } from "../../../shared/api/options";
import { appEnv, type AppEnv } from "../../env";
import { pluginCodeWorkers, type CodeWorkerOffer } from "../../plugins";
import { readSetting, settingView, type PlaceOptionDef } from "./options";

function workerOptions(offers: readonly CodeWorkerOffer[]): Map<string, PlaceOptionDef> {
  const found = new Map<string, PlaceOptionDef>();
  for (const offer of offers) {
    for (const [key, def] of Object.entries(offer.options ?? {})) {
      if (found.has(key) || isOptionKey(key)) {
        throw new Error(
          `The code worker ${offer.id} declares the setting ${key}, which is already taken. Give it another name.`,
        );
      }
      found.set(key, def);
    }
  }
  return found;
}

export function checkWorkerSettings(offers: readonly CodeWorkerOffer[]): void {
  workerOptions(offers);
}

export function workerSetting(offer: CodeWorkerOffer, env: AppEnv) {
  const options = offer.options ?? {};
  return (key: string): string | undefined => {
    const def = options[key];
    return def && readSetting(key, def, env);
  };
}

export function workerOptionDef(key: string): PlaceOptionDef | undefined {
  return workerOptions(pluginCodeWorkers()).get(key);
}

export function workerSettingViews(env: AppEnv = appEnv()): OptionView[] {
  return [...workerOptions(pluginCodeWorkers(env))].map(([key, def]) =>
    settingView(key, def, env, null, {
      feature: "codeWorkers",
      label: def.label,
      hint: def.hint,
      placeholder: def.placeholder ?? null,
    }),
  );
}
