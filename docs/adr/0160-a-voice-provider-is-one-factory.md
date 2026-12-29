# ADR 0160: A voice call provider is one factory that owns everything about itself

- Status: **accepted** (extends [0155](0155-live-voice-calls-over-gpt-live.md), [0156](0156-deepgram-voice-agent-as-a-second-call-provider.md) and [0159](0159-local-voice-calls-run-in-the-app.md))
- Date: 2026-12-29

## Context

With three providers, what the app knew about each one was spread out: its
transport in the contract, its prices and voices in `calls.settings.ts`, its
key lookup in `calls.admission.ts`, its error code in `calls.redial.ts`, and
its line as a named field on `CallController`. Adding a provider meant editing
each of those, and several asked `provider === "openai"`.

## Decision

- **A provider is a `VoiceProvider`**, defined in
  `apps/web/src/core-plugins/calls/server/voice-provider.ts`: its name, its
  prices, how to get its key, and how to open a line.
- **Each provider is one factory** in `server/providers/`: `openai()`,
  `deepgram()` and `local()`. Its key storage and model files sit beside it.
- **`CallController` takes a list of providers** and never asks which one it
  has. A call keeps its provider for redial, cost and the daily limit.
- **Facts the browser also needs** (label, transport, voices, default voice,
  error code) are one table, `VOICE_PROVIDERS` in the contract.
- **Tests pass their own list.** `withLine` in
  `tests/server/api/calls/fake-provider.ts` gives a real provider a fake line.

## Consequences

- Adding a provider is one file in `server/providers/`, one row in
  `VOICE_PROVIDERS`, one settings check, and one entry in
  `createCallController`.
- A controller built without a provider refuses calls on it, so a test for one
  provider can no longer reach another by mistake.
- Every provider now receives the opening greeting. GPT-Live ignores it.

## Alternatives considered

- **Keep the lookup tables.** They were type-checked, but one provider's facts
  stayed in six files.
- **Move settings checks into the factory too.** Settings are saved without a
  controller, so the checks stay a table in `calls.settings.ts`.
