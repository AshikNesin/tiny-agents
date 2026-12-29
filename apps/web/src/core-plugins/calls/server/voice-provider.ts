import type { VoiceCallProvider } from "../contract";
import type { VoiceLine } from "./voice-line";

export interface VoiceRates {
  readonly activePerSecond: number;
  readonly standbyPerSecond: number;
}

export interface VoiceProvider<
  Name extends VoiceCallProvider = VoiceCallProvider,
> extends VoiceLine {
  readonly name: Name;
  readonly rates: VoiceRates;
  credential(): Promise<string>;
}

export interface VoiceProviders {
  get(name: VoiceCallProvider): VoiceProvider;
}

export function createVoiceProviders(list: readonly VoiceProvider[]): VoiceProviders {
  const byName = new Map<VoiceCallProvider, VoiceProvider>();
  for (const provider of list) {
    if (byName.has(provider.name)) {
      throw new Error(`Two voice providers are named ${provider.name}.`);
    }
    byName.set(provider.name, provider);
  }
  return {
    get(name) {
      const provider = byName.get(name);
      if (!provider) throw new Error(`No ${name} voice provider is set up.`);
      return provider;
    },
  };
}

export function callCostUsd(rates: VoiceRates, activeSeconds: number, standbySeconds = 0): number {
  const raw =
    Math.max(0, activeSeconds) * rates.activePerSecond +
    Math.max(0, standbySeconds) * rates.standbyPerSecond;
  return Math.round(raw * 10_000) / 10_000;
}

export function dailyLimitReached(rates: VoiceRates, spentUsd: number, limitUsd: number): boolean {
  return rates.activePerSecond > 0 && spentUsd >= limitUsd;
}
