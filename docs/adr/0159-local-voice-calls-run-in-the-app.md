# ADR 0159: Local voice calls run their speech models inside the app, with the bot as the only brain

- Status: **accepted** (extends [0155](0155-live-voice-calls-over-gpt-live.md) and [0156](0156-deepgram-voice-agent-as-a-second-call-provider.md); amended by [0161](0161-speech-recognition-is-tinyasr-in-a-worker.md): the recognizer is now TinyASR)
- Date: 2026-12-29

## Context

Both call providers send the owner's voice to a company and charge by the
minute. [pi-roam-voice](https://github.com/badlogic/pi-roam-voice) (MIT) showed
that a CPU can do the speech: its `pi-speech` server puts Silero, Parakeet and
Supertonic behind one WebSocket.

A first version of this change connected to a `pi-speech` server the owner ran.
That meant a second program to install, an address, a token and a protocol, to
reach three public models. The app already ran one of them: Voice input uses
Parakeet through `transcribe-cpp`, which can run Silero too. Only speaking was
missing.

## Decision

- **The models run in the app's own process.** `providers/local.engine.ts` is the
  only file that touches them: Silero and Parakeet through `transcribe-cpp`,
  Supertonic through `sherpa-onnx-node`, one new dependency with prebuilt
  binaries for the platforms we ship. All three work off the main thread.
- **Nothing downloads until the owner accepts.** The voices carry an OpenRAIL-M
  licence, so Settings → Features names it on the download button.
  `providers/local.models.ts` pins each file by revision, size and SHA-256. The
  recognizer is Voice input's own file, shared.
- **The bot is the only brain.** `providers/local.ts` implements `VoiceLine` with no
  voice model of its own. Every finished utterance is a hand-off, and the first
  paragraph of the reply is read aloud word for word
  (`OpenLine.readsVerbatim`), sentence by sentence while it streams.
- **The utterance is read again as it grows.** Parakeet's streaming mode gives
  its first words only after about two seconds of sound, too late to interrupt.
  A whole read of a short utterance is quick, so `providers/local.listener.ts`
  repeats it while the bot talks, and reads ahead at the start of a pause so
  the text is ready when the pause ends.
- **Speech over the bot pauses it; words settle it.** A glimpse of real words
  pauses playback. If the finished words were the owner's, the rest of the
  reply is dropped. If they were the bot's own voice, it says the sentence
  again, once.
- **Echo is judged by words, letters and time.** `calls.turns.ts` also compares
  letters, because an echo is often misheard ("Hyatt's Atlas"). Sound already
  known to be only echo is cut from the utterance before it is read again.
- **A spoken approval still needs the whole question heard.** The line keeps a
  clock of what it has played, and a yes said over the question is refused.
- **It is free, so the daily limit does not apply,** and there is no standby.
- **No fallback to another provider.** `voiceLineFor` throws when a provider
  has no line, so a call the owner meant to keep private never reaches OpenAI.

## Consequences

- Calls are English only, like Voice input, because they share its recognizer.
- A call needs far more memory than the basic app; the self-host guide has the
  measured numbers. The recognizer stays loaded after the first call, as it
  does for Voice input.
- Voice input and a call share one recognizer, so dictating during a call can
  make the call miss a sentence; the call then shows a warning.
- Replies start only after the bot's model has written a sentence, so a slow
  model makes a slow call.
- The bot's own model provider still sees the transcribed words, as with typed
  messages. Only the audio stays home.
- A crash in a native library would take the app down with it, a risk Voice
  input already carried.

## Alternatives considered

- **Connect to a `pi-speech` server.** Built first, then replaced. It moves the
  memory to another machine, but asks the owner to run and secure one more
  program. `VoiceLine` still allows it if a small server ever needs that.
- **Ship and manage the `pi-speech` program.** Same models, with a binary to
  download, start, watch and update.
- **Run Parakeet through `sherpa-onnx` as well.** One library instead of two,
  but a second copy of a large model for anyone who also uses Voice input.
- **Put a small language model in front of the bot, as Deepgram does.** Faster
  small talk, at the price of a second voice that can disagree with the bot.
