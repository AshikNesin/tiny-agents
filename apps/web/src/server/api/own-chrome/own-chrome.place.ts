import { eq } from "drizzle-orm";
import { logger } from "@groot/core/logger";
import type { BrowserTransport } from "@tiny-agents/sandbox/browser";
import { app } from "../../app-root";
import { bots, db } from "../../db";
import type { AppBrowserPlace } from "../bots/browser-place";
import { readPlacedProfile } from "../bots/browser.targets";
import { connectedChrome } from "./own-chrome.service";

const NOT_CONNECTED =
  "The owner's Chrome is not connected. Ask them to open Chrome and turn on “Let bots use this Chrome” in the tiny-agents extension. Nothing was opened anywhere else.";

async function botName(profile: string): Promise<string> {
  const id = readPlacedProfile(profile)?.botId;
  const bot = id
    ? await db.query.bots.findFirst({ where: eq(bots.id, id), columns: { name: true } })
    : undefined;
  return bot?.name ?? "A bot";
}

function ignoreGone(error: unknown): void {
  logger.debug({ error }, "The owner's Chrome could not show who is driving");
}

const transport: BrowserTransport = Object.assign(
  async (...[profile, open]: Parameters<BrowserTransport>) => {
    const chrome = connectedChrome();
    if (!chrome) throw new Error(NOT_CONNECTED);
    return chrome.open({ id: profile, label: await botName(profile) }, open);
  },
  {
    takeover(profile: string, reason: string | undefined) {
      for (const { chrome } of app().ownChrome.connected) {
        void chrome
          .request("takeover", { driver: profile, reason: reason ?? null })
          .catch(ignoreGone);
      }
    },
  },
);

export async function handBack(profile: string): Promise<void> {
  const placed = readPlacedProfile(profile);
  if (!placed) return;
  await app().browserSessions?.setDriver({ profile, tab: placed.botId }, "agent");
}

export const ownChromePlace: AppBrowserPlace = {
  id: "own-chrome",
  label: "My Chrome",
  note: "The bot works in its own tab group in your Chrome, with your logins. It never sees your other tabs. Your computer must be on. Connect it in Settings → My Chrome.",
  transport: () => transport,
  liveViewHint: () =>
    "This bot browses in its own tab group in your Chrome. Watch it there, and hand it back from the extension's panel.",
};
