import {
  createBrowserSessions,
  createChromiumTransport,
  createRemoteCdpTransport,
  type BrowserSessions,
  type BrowserTransport,
} from "@tiny-agents/sandbox/browser";
import { sandboxConfigured, sandboxConnection } from "../sandbox/sandbox-host";
import { appEnv, type AppEnv } from "../../env";
import { isLocale, isTimeZone, option } from "../options/options";
import { featureOn } from "../options/features";
import { app } from "../../app-root";

function browserTransport(env: AppEnv = appEnv()): BrowserTransport {
  const region = browserRegion(env);
  const executable = env.BROWSER_EXECUTABLE_PATH;
  if (executable) return createChromiumTransport({ executablePath: executable, ...region });
  const connection = sandboxConnection(env);
  if (connection) return createRemoteCdpTransport({ connection, ...region });
  return createChromiumTransport(region);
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

export function browserLiveViewHint(env: AppEnv = appEnv()): string | undefined {
  if (!featureOn("browser")) return "Turn on Browser in Settings → Features.";
  if (env.BROWSER_EXECUTABLE_PATH) {
    return "BROWSER_EXECUTABLE_PATH runs a headless browser on this server, so there is nothing to show. Unset it and turn on Sandbox in Settings → Features for a live browser on the sandbox VM.";
  }
  if (!sandboxConfigured(env)) {
    return "Bots browse headless on this server, so there is nothing to show. Turn on Sandbox and set its host in Settings → Features for a live browser on the sandbox VM.";
  }
  return undefined;
}

export function getBrowserSessions(env: AppEnv = appEnv()): BrowserSessions {
  return (app().browserSessions ??= createBrowserSessions({
    profilesDir: env.BROWSER_PROFILES_DIR,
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
