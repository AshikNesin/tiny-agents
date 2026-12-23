import type { BrowserTarget } from "@tiny-agents/sandbox/browser";
import { conversationOwner } from "../bots/bots.owner";

export const SHARED_BROWSER_PROFILE = "shared";

export function ownBrowserProfile(botId: string): string {
  return `bot-${botId}`;
}

export function readOwnProfile(profile: string): string | undefined {
  return /^bot-(.+)$/.exec(profile)?.[1];
}

export function placedBrowserProfile(placeId: string, botId: string): string {
  return `at-${placeId}--${botId}`;
}

export interface PlacedProfile {
  placeId: string;
  botId: string;
}

export function readPlacedProfile(profile: string): PlacedProfile | undefined {
  const [, placeId, botId] = /^at-(.+?)--(.+)$/.exec(profile) ?? [];
  return placeId && botId ? { placeId, botId } : undefined;
}

export function serverProfileOf(bot: { id: string; browserProfile: string }): string {
  return bot.browserProfile === "own" ? ownBrowserProfile(bot.id) : SHARED_BROWSER_PROFILE;
}

export function browserTargetForBot(bot: {
  id: string;
  browserProfile: string;
  browserPlace: string | null;
}): BrowserTarget {
  return {
    profile: bot.browserPlace
      ? placedBrowserProfile(bot.browserPlace, bot.id)
      : serverProfileOf(bot),
    tab: bot.id,
  };
}

export async function browserTargetForConversation(conversationId: number): Promise<BrowserTarget> {
  const owner = await conversationOwner(conversationId);
  return owner
    ? browserTargetForBot(owner.bot)
    : { profile: SHARED_BROWSER_PROFILE, tab: `conversation-${conversationId}` };
}
