import type { BrowserPlace } from "@tiny-agents/sandbox/browser";
import type { AppEnv } from "../../env";
import type { PlaceOptionDef } from "../options/options";

export type AppBrowserPlace<Key extends string = string> = BrowserPlace<
  Key,
  AppEnv,
  PlaceOptionDef
>;
