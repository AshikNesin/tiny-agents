import { describe, expect, it } from "vite-plus/test";
import { deepgram } from "../../../../apps/web/src/core-plugins/calls/server/providers/deepgram";
import { local } from "../../../../apps/web/src/core-plugins/calls/server/providers/local";
import { openai } from "../../../../apps/web/src/core-plugins/calls/server/providers/openai";
import {
  callCostUsd,
  createVoiceProviders,
  dailyLimitReached,
} from "../../../../apps/web/src/core-plugins/calls/server/voice-provider";

describe("voice providers", () => {
  it("finds a provider by name and refuses one that was not set up", () => {
    const deepgramProvider = deepgram();
    const providers = createVoiceProviders([openai(), deepgramProvider]);
    expect(providers.get("deepgram")).toBe(deepgramProvider);
    expect(() => providers.get("local")).toThrow("No local voice provider is set up.");
  });

  it("refuses two providers with the same name", () => {
    expect(() => createVoiceProviders([local(), local()])).toThrow(
      "Two voice providers are named local.",
    );
  });

  it("prices a call by each provider's own rates", () => {
    expect(callCostUsd(openai().rates, 120, 60)).toBe(0.12);
    expect(callCostUsd(deepgram().rates, 120, 60)).toBe(0.15);
    expect(callCostUsd(local().rates, 120, 60)).toBe(0);
  });

  it("applies the daily limit only to a provider that charges", () => {
    expect(dailyLimitReached(openai().rates, 5, 5)).toBe(true);
    expect(dailyLimitReached(openai().rates, 4.99, 5)).toBe(false);
    expect(dailyLimitReached(local().rates, 5, 5)).toBe(false);
  });
});
