import { Boom } from "@groot/core/errors";
import { findBotRow, type BotWithLinks } from "../../../server/api/bots/bots.conversation";
import type { VoiceCallSettings } from "../contract";
import {
  chosenOpenAiAccountId,
  dailyLimitReached,
  eligibleOpenAiAccounts,
  readCallSettings,
  readDeepgramKeyRef,
  resolveDeepgramCallKey,
  resolveOpenAiCallKey,
  spentTodayUsd,
} from "./calls.settings";

export interface AdmittedCall {
  bot: BotWithLinks;
  apiKey: string;
  settings: VoiceCallSettings;
  spentBefore: number;
}

export async function admitCall(input: {
  botId: string;
  timeZone: string;
  now: number;
  resolveKey: ((providerId: string) => Promise<string | undefined>) | undefined;
  resolveDeepgramKey?: () => Promise<string | undefined>;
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
  const apiKey = await resolveCallKey(settings, input);
  const spentBefore = spentTodayUsd(input.timeZone, input.now);
  if (dailyLimitReached(settings.provider, spentBefore, settings.dailyLimitUsd)) {
    throw Boom.conflict(
      `You reached your $${settings.dailyLimitUsd.toFixed(2)} daily voice call limit. Raise it in Settings → Features or try again tomorrow.`,
      undefined,
      "DAILY_LIMIT",
    );
  }
  return { bot, apiKey, settings, spentBefore };
}

async function resolveCallKey(
  settings: VoiceCallSettings,
  input: {
    resolveKey: ((providerId: string) => Promise<string | undefined>) | undefined;
    resolveDeepgramKey?: () => Promise<string | undefined>;
  },
): Promise<string> {
  if (settings.provider === "local") return "";
  if (settings.provider === "deepgram") {
    if (!readDeepgramKeyRef()) {
      throw Boom.conflict(
        "Add your Deepgram API key in Settings → Features before starting a call.",
        undefined,
        "NO_ACCOUNT",
      );
    }
    const apiKey = await (input.resolveDeepgramKey ?? resolveDeepgramCallKey)();
    if (!apiKey) {
      throw Boom.conflict(
        "Could not read the saved Deepgram key. Check Settings → Features.",
        undefined,
        "ACCOUNT_LOCKED",
      );
    }
    return apiKey;
  }
  const accountId = chosenOpenAiAccountId(settings, eligibleOpenAiAccounts());
  if (!accountId) {
    throw Boom.conflict(
      "Pick an OpenAI account with a saved API key in Settings → Features.",
      undefined,
      "NO_ACCOUNT",
    );
  }
  const apiKey = await resolveOpenAiCallKey(accountId, input.resolveKey);
  if (!apiKey) {
    throw Boom.conflict(
      "Could not read the saved OpenAI key. Check Settings → Models.",
      undefined,
      "ACCOUNT_LOCKED",
    );
  }
  return apiKey;
}
