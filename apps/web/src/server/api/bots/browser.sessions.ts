import {
  chooseBrowserPlace,
  createBrowserSessions,
  type BrowserSessions,
  type BrowserTransport,
} from "@tiny-agents/sandbox/browser";
import { pluginBrowserPlaces } from "../../plugins";
import type { AppBrowserPlace } from "./browser-place";
import { chosenPlaceId, placeSetting } from "../options/place-settings";
import { appEnv, browserProfilesDir, type AppEnv } from "../../env";
import { isLocale, option } from "../options/options";
import { isTimeZone } from "../../../shared/routines-schedule";
import { featureOn } from "../options/features";
import { app } from "../../app-root";

const FALLBACK_PLACE = "local";

const inputFor = (env: AppEnv) => (place: AppBrowserPlace) => ({
  env,
  setting: placeSetting(place, env),
});

function browserPlace(env: AppEnv): AppBrowserPlace {
  return chooseBrowserPlace(
    pluginBrowserPlaces(),
    inputFor(env),
    chosenPlaceId("browser", env),
    FALLBACK_PLACE,
  );
}

function browserTransport(env: AppEnv = appEnv()): BrowserTransport {
  const place = browserPlace(env);
  return place.transport(inputFor(env)(place), browserRegion(env));
}

const DEFAULT_REGION = { locale: "en-IN", timezone: "Asia/Kolkata" };

function browserRegion(env: AppEnv = appEnv()): { locale: string; timezone: string } {
  const locale = option("browserLocale", env);
  const timezone = option("browserTimezone", env);
  return {
    locale: locale && isLocale(locale) ? locale : DEFAULT_REGION.locale,
    timezone: timezone && isTimeZone(timezone) ? timezone : DEFAULT_REGION.timezone,
  };
}

export const BROWSER_OFF = "Turn on Browser in Settings → Features.";

export function browserLiveViewHint(env: AppEnv = appEnv()): string | undefined {
  if (!featureOn("browser")) return BROWSER_OFF;
  const place = browserPlace(env);
  return place.liveViewHint?.(inputFor(env)(place));
}

export function getBrowserSessions(env: AppEnv = appEnv()): BrowserSessions {
  return (app().browserSessions ??= createBrowserSessions({
    profilesDir: browserProfilesDir(env),
    scale: Number(env.BROWSER_SCALE) === 1 ? 1 : 2,
    allowedPrivateHosts: option("browserAllowedPrivateHosts", env),
    transport: browserTransport(env),
  }));
}

export async function restartBrowserSessions(): Promise<void> {
  const root = app();
  const current = root.browserSessions;
  root.browserSessions = undefined;
  await current?.closeAll();
}

export function setBrowserSessionsForTests(fake: BrowserSessions | undefined): void {
  app().browserSessions = fake;
}
