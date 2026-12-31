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
  "selfStartsPerDay",
  "t3codeUrl",
  "t3codeToken",
  "t3codeOrchestratorThread",
  "voiceInputLanguage",
] as const;

export type OptionKey = (typeof OPTION_KEYS)[number];

export type PlaceSocket = "sandbox" | "browser";

export interface PlaceField {
  socket: PlaceSocket;
  place: string;
  label: string;
  hint: string;
  placeholder: string | null;
}

export type OptionCard = FeatureName | "clock" | "notifications" | "t3code";

export interface CoreField {
  feature: OptionCard;
  label: string;
  hint: string;
  placeholder: string | null;
}

export interface OptionView {
  key: string;
  secret: boolean;
  value: string | null;
  set: boolean;
  env: string | null;
  field: PlaceField | null;
  core: CoreField | null;
}

export interface OptionsData {
  options: OptionView[];
}

export interface SaveOptionBody {
  value: string;
}

export type FeatureName = "sandbox" | "browser" | "computer" | "webSearch" | "voice";

export type Features = Record<FeatureName, boolean>;

export interface FeatureSwitchView {
  name: FeatureName;
  title: string;
  description: string;
  needs: FeatureName | null;
}

export interface SandboxPlaceView {
  id: string;
  label: string;
  note: string | null;
  inSettings: boolean;
}

export interface BrowserPlaceView {
  id: string;
  label: string;
  note: string | null;
}

export interface FeaturesData {
  features: Features;
  switches: FeatureSwitchView[];
  plugins: string[];
  sandboxPlaces: SandboxPlaceView[];
  browserPlaces: BrowserPlaceView[];
  botBrowserPlaces: BrowserPlaceView[];
}

export interface SaveFeatureBody {
  on: boolean;
}

export interface SandboxKeyData {
  publicKey: string | null;
}

export function isOptionKey(value: string): value is OptionKey {
  return (OPTION_KEYS as readonly string[]).includes(value);
}

export const optionEndpoints = {
  list: endpoint<OptionsData>()("get", "/options"),
  save: endpoint<OptionsData, SaveOptionBody>()("put", "/options/:key"),
  features: endpoint<FeaturesData>()("get", "/features"),
  saveFeature: endpoint<FeaturesData, SaveFeatureBody>()("put", "/features/:name"),
  sandboxKey: endpoint<SandboxKeyData>()("get", "/features/sandbox/key"),
};
