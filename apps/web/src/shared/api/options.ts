import { endpoint } from "./endpoint";

export const OPTION_KEYS = [
  "pushoverApiToken",
  "pushoverUserKey",
  "tinyfishApiKey",
  "browserAllowedPrivateHosts",
  "browserLocale",
  "browserTimezone",
  "sandboxHost",
  "sandboxUser",
  "sandboxPort",
  "sandboxSshKey",
  "sandboxEgressAllowlist",
  "sandboxProvider",
  "sandboxInstaboxApiKey",
  "sandboxInstaboxMachine",
  "sandboxInstaboxTemplate",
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

export const FEATURE_NAMES = ["sandbox", "browser", "computer", "webSearch", "voice"] as const;

export type FeatureName = (typeof FEATURE_NAMES)[number];

export type Features = Record<FeatureName, boolean>;

export interface FeaturesData {
  features: Features;
  plugins: string[];
}

export interface SaveFeatureBody {
  on: boolean;
}

export interface SandboxKeyData {
  publicKey: string | null;
}

export const optionEndpoints = {
  list: endpoint<OptionsData>()("get", "/options"),
  save: endpoint<OptionsData, SaveOptionBody>()("put", "/options/:key"),
  features: endpoint<FeaturesData>()("get", "/features"),
  saveFeature: endpoint<FeaturesData, SaveFeatureBody>()("put", "/features/:name"),
  sandboxKey: endpoint<SandboxKeyData>()("get", "/features/sandbox/key"),
};
