# ADR 0156: Deepgram's Voice Agent API is a second call provider, reached through a server relay

- Status: **accepted** (extends [0155](0155-live-voice-calls-over-gpt-live.md); narrows its "no relay" stance to OpenAI only)
- Date: 2026-12-27

## Context

ADR 0155 built voice calls on one voice engine, OpenAI GPT-Live, behind the
`VoiceLine` port. The owner asked for Deepgram's Voice Agent API as well:
it has Flux speech-to-text and text-to-speech with a turn-confirmation model
that holds agent audio until the owner's turn is confirmed, it hears
backchannels, and it costs $0.075 a minute.

Two things differ from GPT-Live and shape the design:

- **Deepgram has no browser-friendly credential.** Its documented browser SDK
  fetches a short-lived token from a route that holds the API key server-side.
  Putting the key in the page, or minting tokens for a browser-owned socket,
  would break the controller model ADR 0155 chose: the server owns the line,
  redials it, closes it on sign-out and boot, and reads its usage.
- **Its conversation model is thinner.** There is one client-side function
  (`delegate_to_bot`), an append-only `UpdatePrompt`, and `InjectAgentMessage`
  for anything the server wants said. There is no silent thinking channel.
- **It bills socket time and has no pause.** Usage is "WebSocket connection
  time"; the 14 client messages include no standby, and `KeepAlive` exists to
  keep an idle socket open (and billed). The only way to stop billing is to
  close the socket.

## Decision

- **Providers are a setting, not a fork.** `VoiceCallSettings.provider` is
  `"openai"` or `"deepgram"`; `voice`, `speechEagerness`, `providerId` (OpenAI)
  and `thinkModel` (Deepgram) are validated per provider in
  `apps/web/src/core-plugins/calls/server/calls.settings.ts`.
  `voice-provider.ts` picks the provider ([0160](0160-a-voice-provider-is-one-factory.md)), and
  `CallController` stays provider-agnostic: admission, redial, standby, daily
  limit, approvals and the model hook are shared.
- **The Deepgram key is an app credential in the vault.** The owner pastes it
  once in Settings → Features; `calls.settings.ts` checks it with
  `GET /v1/auth/token`, stores it through the existing `createAppCredential`
  bound to `api.deepgram.com`, and keeps only a hint in `kv`. The browser never
  sees the key.
- **Audio is relayed through the `calls` plugin.** `calls.ws.ts` upgrades
  `GET /api/v1/calls/ws?ticket=…` with the shared `onUpgrade` and
  one-time `createTicketStore` tickets the dictation plugin already uses. The
  browser sends 24 kHz `linear16` PCM over the socket; the server forwards it
  to Deepgram's `/v1/agent/converse` socket and streams Deepgram's audio back,
  plus three signals (`userStartedSpeaking`, `agentStartedSpeaking`,
  `agentAudioDone`) so the page can cut playback on barge-in. Redial issues a
  fresh ticket instead of a WebRTC answer. This reverses the design note's
  "relay audio through our server" rejection for this provider only, because
  the alternative is exposing the key.
- **The bot stays the brain.** `deepgram.ts` sends the bot persona, scrubbed
  history and a fixed opening greeting in `Settings`, declares one
  client-side function `delegate_to_bot` with `defer_until_eot: true`, and
  answers each `FunctionCallRequest` at once with a fixed acknowledgement. A
  hand-off therefore becomes a `needsWork` event exactly as with GPT-Live, and
  results come back as `InjectAgentMessage`. Progress notes degrade to
  `UpdatePrompt` lines marked as replacing each other.
- **A think model must accept function tools at its default effort.** Every
  session declares `delegate_to_bot`, and Deepgram calls OpenAI through Chat
  Completions, where OpenAI allows function tools only with
  `reasoning_effort: "none"`. Deepgram's guide for `reasoning_mode` accepts
  `low`, `medium` and `high` but not `none`. An OpenAI model that reasons by
  default (`gpt-6-luna` defaults to `medium`) therefore fails every reply with
  `FAILED_TO_THINK`, whether or not `reasoning_mode` is sent. Do not add one to
  `DEEPGRAM_THINK_PRESETS`, and do not set `reasoning_mode` on the others. Try
  a new preset on a live call with the function attached, since a call without
  it passes.
- **Standby closes the line; the browser wakes it.** After
  `DEEPGRAM_SLEEP_AFTER_MS` (60 s) without the owner speaking or anything to
  say, `deepgram.ts` emits `asleep`, closes the Deepgram socket (no `closed`
  event, so it is not treated as a drop), and bills nothing. While the bot is
  working or waiting on the owner, `CallController` holds the line open
  through `OpenLine.keepAwake(true)`, so a running job or an open approval
  never sleeps the line; work that starts on a sleeping line wakes it. The
  page keeps analysing the microphone, holds the last two seconds of audio,
  and on sustained speech (three 50 ms samples above 0.06 RMS, so a cough or
  a chair does not count) calls `POST /calls/redial` with `reason: "wake"`,
  which opens a fresh session seeded with the transcript and flushes the held
  audio into it. A wake shows as standing by, not as reconnecting. A Deepgram
  `presence_check` does not count as activity.
- **Cost is per provider.** `VOICE_PROVIDER_RATES` in `calls.settings.ts` owns
  the numbers: OpenAI $0.05/$0.02 per minute, Deepgram $0.075 for every
  connected minute. The daily limit, warning and end-of-call accounting read
  the provider from the call's own settings.

## Consequences

- A Deepgram call adds one server hop for audio. On a LAN or same-box
  deployment this is a few milliseconds; it is the price of keeping the key
  off the client. GPT-Live keeps its direct WebRTC path.
- Standing by on Deepgram is free but audible: the first words of a wake go
  through a reconnect (ticket, socket, Settings) before Deepgram hears them,
  so the opening of the first sentence after a long quiet may clip. The
  minute before sleep still bills.
- Deepgram's `Error` events end the session; `redialReasonForClose` treats a
  `MAXIMUM_SESSION_LENGTH_REACHED` close as the `"limit"` reason, so a two-hour
  call redials with its history rather than ending.
- Speech eagerness maps to Flux end-of-turn thresholds; the exact values are
  a first guess and are checked in the live matrix, not in tests.
- A third provider means a third `VoiceLine` and, if it cannot hold a key
  server-side, a second relay. The settings shape is flat on purpose so the
  form and the controller do not grow per provider.

## Alternatives considered

- **A `deepgram` provider kind under Settings → Models.** Model accounts there
  are chat LLMs with discovery; Deepgram's voice API is neither, and the
  models UI would show an account no bot can use.
- **The hosted `@deepgram/agents` browser SDK with ephemeral tokens.** It
  duplicates the call pill and reconnect logic the plugin already has, and a
  browser-owned socket cannot be closed by the server on sign-out or boot.
- **Letting Deepgram's model call the bot's tools directly.** Rejected for the
  same reason as in ADR 0155: it would be a second brain outside the gate.
