# ADR 0159: pi-speech is a third call provider, on a server the owner runs, with the bot as the only brain

- Status: **accepted** (extends [0155](0155-live-voice-calls-over-gpt-live.md) and [0156](0156-deepgram-voice-agent-as-a-second-call-provider.md))
- Date: 2026-12-29

## Context

Both call providers send the owner's voice to a company and charge by the
minute. The design note for voice calls left "a fully local voice" for later.
[pi-roam-voice](https://github.com/badlogic/pi-roam-voice) (MIT) now ships one:
`pi-speech`, a single Rust program with Silero voice detection, Parakeet speech
recognition and Supertonic speech, all on the CPU, behind one WebSocket.

It differs from GPT-Live and Deepgram in one way that shapes the design: it
hears and speaks, but does not think. There is no conversation model in it.

## Decision

- **The owner runs the server; tiny-agents connects to it.** Settings →
  Features takes its address and token. `pi-speech-server.ts` checks both
  against the running server, keeps the token as an app credential in the vault
  bound to that host, and refuses plain `http` to an address on the internet.
  tiny-agents does not download or start it: its voices carry an OpenRAIL-M
  licence that a person has to accept, and its models would more than double
  the memory a small install needs.
- **The bot is the only brain.** `pi-speech.ts` implements `VoiceLine` with no
  voice model of its own. Every finished utterance is a hand-off, and the first
  paragraph of the bot's reply is read aloud word for word
  (`OpenLine.readsVerbatim`). `calls.observer.ts` speaks it sentence by
  sentence while it streams, because waiting for the paragraph would be heard
  as silence, and `buildModelCallNote` tells the bot it is being read aloud.
- **Audio uses the relay from ADR 0156 unchanged.** The page still speaks
  24 kHz PCM; `pcm-resampler.ts` converts on the server.
- **Interrupting is decided on words, not loudness.** Speech over the bot cuts
  it off only once it holds real words that are not the bot's own voice coming
  back (`calls.turns.ts`). The rest of that reply stays in the chat. "Hold on"
  only stops the talking; "cancel that" stops the work.
- **A spoken approval still needs the whole question heard.** pi-speech reports
  no playback times, so the line keeps a clock of what it has sent and gives a
  question an end time only when it has played to the end. A yes said over the
  question is refused and the question is asked again.
- **It is free, so the daily limit does not apply.** `dailyLimitReached` in
  `calls.settings.ts` asks whether the provider charges at all. There is no
  standby either, since an open line costs nothing.
- **No fallback to another provider.** `voiceLineFor` throws when a provider
  has no line, so a call the owner meant to keep private never reaches OpenAI.

## Consequences

- Replies start only after the bot's own model has written a sentence, so a
  slow model makes a slow call. GPT-Live and Deepgram cover that wait with
  small talk; this provider cannot, which is why the bot is told to say what it
  is about to do before it uses tools.
- The bot's own model provider still sees the transcribed words, as with typed
  messages. Only the audio stays home.
- The rate is one turn per utterance: a thought split by a long pause becomes
  two messages, the second steering the first.
- Echo is judged sentence by sentence, because when the bot's voice leaks into
  the microphone pi-speech returns both voices in one transcript. In a scripted
  call on the real models with echo mixed in, the owner's sentence was kept and
  the bot's dropped, but an echo the recognizer misheard sometimes cut the bot
  off or reached it as a message. The browser's echo canceller is expected to
  catch most of it; headphones avoid it.

## Alternatives considered

- **Bundle and manage the program, as pi-roam-voice does.** One click instead
  of a server to run. Left as a follow-up for the reasons above; the adapter
  would not change, only where the address comes from.
- **Put a small language model in front of it, as Deepgram does.** It would
  answer small talk sooner, at the price of a second model, a second bill and a
  second voice that can disagree with the bot.
- **Extend the dictation plugin's Parakeet.** It has no voice detection or
  speech, which are the harder parts.
- **Copy its headphone switch, voice log and multi-tab rooms.** A call here is
  one owner on one page, and captions already show what was heard.
