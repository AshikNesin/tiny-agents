import { Boom } from "@groot/core/errors";
import { findBotRow, type BotWithLinks } from "../../../server/api/bots/bots.conversation";
import type { VoiceCallSettings } from "../contract";
import { readCallSettings, spentTodayUsd } from "./calls.settings";
import { dailyLimitReached, type VoiceProvider, type VoiceProviders } from "./voice-provider";

export interface AdmittedCall {
  bot: BotWithLinks;
  provider: VoiceProvider;
  apiKey: string;
  settings: VoiceCallSettings;
  spentBefore: number;
}

export async function admitCall(input: {
  botId: string;
  timeZone: string;
  now: number;
  providers: VoiceProviders;
}): Promise<AdmittedCall> {
  const bot = await findBotRow(input.botId);
  if ((bot.guests?.length ?? 0) > 0) {
    throw Boom.forbidden(
      "Voice calls are disabled on bots shared with guests.",
      undefined,
      "SHARED_BOT",
    );
  }
  const settings = readCallSettings();
  const provider = input.providers.get(settings.provider);
  const apiKey = await provider.credential();
  const spentBefore = spentTodayUsd(input.timeZone, input.now);
  if (dailyLimitReached(provider.rates, spentBefore, settings.dailyLimitUsd)) {
    throw Boom.conflict(
      `You reached your $${settings.dailyLimitUsd.toFixed(2)} daily voice call limit. Raise it in Settings → Features or try again tomorrow.`,
      undefined,
      "DAILY_LIMIT",
    );
  }
  return { bot, provider, apiKey, settings, spentBefore };
}
