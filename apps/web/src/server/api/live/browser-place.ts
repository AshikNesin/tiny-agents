import type { BrowserPlace } from "@tiny-agents/sandbox/browser";
import { slot } from "@tiny-agents/plugin";
import type { AppEnv } from "../../env";
import type { PlaceOptionDef } from "../options/options";

export type AppBrowserPlace<Key extends string = string> = BrowserPlace<
  Key,
  AppEnv,
  PlaceOptionDef
>;

export const BrowserPlaces = slot<AppBrowserPlace>("browser.places");
export const BotBrowserPlaces = slot<AppBrowserPlace>("browser.bot-places");
