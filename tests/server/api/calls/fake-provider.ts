import type { VoiceLine } from "../../../../apps/web/src/core-plugins/calls/server/voice-line";
import type { VoiceProvider } from "../../../../apps/web/src/core-plugins/calls/server/voice-provider";

export function withLine(provider: VoiceProvider, line: VoiceLine): VoiceProvider {
  const closeSession = line.closeSession?.bind(line);
  return {
    name: provider.name,
    rates: provider.rates,
    credential: () => provider.credential(),
    open: (input) => line.open(input),
    ...(closeSession ? { closeSession } : {}),
  };
}
