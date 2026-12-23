import {
  chooseBrowserPlace,
  createBrowserSessions,
  type BrowserSessions,
  type BrowserTarget,
  type BrowserTransport,
} from "@tiny-agents/sandbox/browser";
import { prepareBrowser } from "../../plugins";
import { botBrowserPlaces, browserPlaces } from "./browser-places";
import { readPlacedProfile } from "./browser.targets";
import type { AppBrowserPlace } from "./browser-place";
import { chosenPlaceId, placeSetting } from "../options/place-settings";
import { appEnv, type AppEnv } from "../../env";
import { isLocale, option } from "../options/options";
import { isTimeZone } from "../../../shared/routines-schedule";
import { featureOn } from "../options/features";
import { app } from "../../app-root";

const FALLBACK_PLACE = "local";

const inputFor = (env: AppEnv) => (place: AppBrowserPlace) => ({
  env,
  setting: placeSetting(place, env),
});

export function browserPlace(env: AppEnv = appEnv()): AppBrowserPlace {
  return chooseBrowserPlace(
    browserPlaces(),
    inputFor(env),
    chosenPlaceId("browser", env),
    FALLBACK_PLACE,
  );
}

function botBrowserPlace(id: string): AppBrowserPlace {
  const place = botBrowserPlaces().find((candidate) => candidate.id === id);
  if (!place) throw new Error(`No plugin offers a bot the browser "${id}". Choose another one.`);
  return place;
}

function placeOf(profile: string, env: AppEnv): AppBrowserPlace {
  const placed = readPlacedProfile(profile);
  return placed ? botBrowserPlace(placed.placeId) : browserPlace(env);
}

function browserTransport(env: AppEnv = appEnv()): BrowserTransport {
  const opened = new Map<string, BrowserTransport>();
  const transportOf = (profile: string): BrowserTransport => {
    const place = placeOf(profile, env);
    const known = opened.get(place.id);
    if (known) return known;
    const transport = place.transport(inputFor(env)(place), browserRegion(env));
    opened.set(place.id, transport);
    return transport;
  };
  return Object.assign(
    async (...[profile, open]: Parameters<BrowserTransport>) => transportOf(profile)(profile, open),
    {
      wipe: async (profile: string) => transportOf(profile).wipe?.(profile),
      takeover: (profile: string, reason: string | undefined) =>
        transportOf(profile).takeover?.(profile, reason),
    },
  );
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

export const BROWSER_OFF = "Turn on Browser in Settings → Browser.";

export function botPlaceView(profile: string): { label: string; hint: string | null } | undefined {
  const placed = readPlacedProfile(profile);
  if (!placed) return undefined;
  const place = botBrowserPlaces().find((candidate) => candidate.id === placed.placeId);
  if (!place) return { label: placed.placeId, hint: null };
  const hint = place.liveViewHint?.(inputFor(appEnv())(place));
  return { label: place.label, hint: hint ?? null };
}

export function browserLiveViewHint(env: AppEnv = appEnv()): string | undefined {
  if (!featureOn("browser")) return BROWSER_OFF;
  const place = browserPlace(env);
  return place.liveViewHint?.(inputFor(env)(place));
}

export function getBrowserSessions(env: AppEnv = appEnv()): BrowserSessions {
  return (app().browserSessions ??= createBrowserSessions({
    scale: Number(env.BROWSER_SCALE) === 1 ? 1 : 2,
    allowedPrivateHosts: option("browserAllowedPrivateHosts", env),
    transport: browserTransport(env),
    prepare: prepareBrowser,
  }));
}

export async function leaveBrowser(target: BrowserTarget): Promise<void> {
  const sessions = app().browserSessions;
  if (readPlacedProfile(target.profile)) await sessions?.close(target);
  else await sessions?.closeTab(target);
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
