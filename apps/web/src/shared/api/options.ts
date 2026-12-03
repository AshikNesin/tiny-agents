import { endpoint } from "./endpoint";

export const OPTION_KEYS = [
  "pushoverApiToken",
  "pushoverUserKey",
  "tinyfishApiKey",
  "browserAllowedPrivateHosts",
  "browserLocale",
  "browserTimezone",
  "sandboxEgressAllowlist",
  "computerDesktopSize",
  "computerExtraPackages",
  "timeZone",
] as const;

export type OptionKey = (typeof OPTION_KEYS)[number];

export interface OptionView {
  key: OptionKey;
  secret: boolean;
  value: string | null;
  set: boolean;
  env: string | null;
}

export interface OptionsData {
  options: OptionView[];
}

export interface SaveOptionBody {
  value: string;
}

export const optionEndpoints = {
  list: endpoint<OptionsData>()("get", "/options"),
  save: endpoint<OptionsData, SaveOptionBody>()("put", "/options/:key"),
};
