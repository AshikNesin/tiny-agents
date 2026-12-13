# Dictation

Voice input in the bot chat and Code composers. The mic button streams 16 kHz
PCM over `/api/v1/dictation/ws` to the server, which transcribes it with
Parakeet Unified English 0.6B on the CPU (`transcribe-cpp`); the first use
downloads the model into `speech/` next to the agent database.

## Sub-features

- `dictation-start` `Voice input` asks for the mic, shows the download or load
  progress, then turns into `Stop voice input` while listening.
- `dictation-live` words land at the caret as they are recognised; the composer
  is read-only and Send is disabled while listening.
- `dictation-stop` `Stop voice input` flushes the last words and gives the
  caret back.

## How to get to it (user POV)

- Any bot chat composer, or a Code thread's composer: the mic button left of Send.

## Journey

`journeys/dictation.mjs` needs `TA_VERIFY_SPEECH_WAV` (a 16 kHz mono English
WAV; the journey expects the FLEURS sentence from transcribe.cpp's
`samples/fleurs-en.wav`). Copy the model into the run's `speech/` directory
first, or the first drive downloads 731 MB.
