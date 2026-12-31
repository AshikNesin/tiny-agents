# Dictation

Voice input in the bot chat composer. The mic button streams 16 kHz
PCM over `/api/v1/dictation/ws` to the server, which transcribes it with
TinyASR (WebAssembly, in a worker thread) in the language set in Settings →
Features → Voice input (English when empty); the first use downloads the
module and the language's model (about 36 MB) into `speech/` next to the agent
database.

## Sub-features

- `dictation-start` `Voice input` asks for the mic, shows the download or load
  progress, then turns into `Stop voice input` while listening.
- `dictation-live` words land at the caret as they are recognised; the composer
  is read-only and Send is disabled while listening.
- `dictation-stop` `Stop voice input` flushes the last words and gives the
  caret back.

## How to get to it (user POV)

- Any bot chat composer: the mic button left of Send.

## Journey

`journeys/dictation.mjs` needs `TA_VERIFY_SPEECH_WAV` (a 16 kHz mono English
WAV; the journey expects the FLEURS sentence from transcribe.cpp's
`samples/fleurs-en.wav`). Copy the model into the run's `speech/` directory
first (`tinyasr-c2e03f2-relaxed.wasm`, `tinyasr-silero_vad.onnx.gz`,
`tinyasr-en-ru-uk.tzf.gz`), or the first drive downloads about 36 MB.

The same WAV drives the real-model test, which is skipped without them:
`TINYASR_TEST_DATA=<folder holding speech/> TA_VERIFY_SPEECH_WAV=<wav> pnpm test -- tinyasr-real`.
