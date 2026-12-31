# ADR 0161: Speech recognition is TinyASR, run as WebAssembly in a worker thread

- Status: **accepted** (amends [0159](0159-local-voice-calls-run-in-the-app.md))
- Date: 2026-12-31

## Context

Voice input and local voice calls recognized speech with NVIDIA's Parakeet
Unified English 0.6B through `transcribe-cpp`: a 731 MB download, about 1.2 GB
of memory once loaded, and English only. Spanish or German speech came out as
English-sounding nonsense (60 to 80% word error rate on Multilingual
LibriSpeech clips).

Telegram published [TinyASR](https://huggingface.co/TelegramMessenger/TinyASR)
(Apache-2.0): INT4 Zipformer models of 30 to 39 MB per language group, 75
languages, streaming with punctuation, and a Rust library whose WebAssembly
build imports a single function (`env.now`).

## Decision

- **TinyASR replaces Parakeet** for Voice input and for what a local call hears.
  `core-plugins/dictation/server/tinyasr.ts` is the only way in: `openRecognizer`
  downloads what is missing and returns `listen()` (a live session) and
  `read(pcm)` (a whole recording with full context).
- **It runs as WebAssembly, not native code.** The relaxed-SIMD build runs in
  Node 24 with no toolchain, prebuilt binary or `node-gyp`, on every platform we
  ship. A native build would be about twice as fast with threads, but the
  single-thread module already reads 20 to 45 times faster than real time.
- **It runs in one worker thread** (`tinyasr.worker.ts`, built as
  `dist/server/speech-worker.js`). TinyASR's calls are synchronous; on the main
  thread one 100 ms chunk could hold the event loop for up to 400 ms. Requests
  run one at a time in the order they came, as the shared recognizer did before.
- **One language per recognition, chosen by the owner.** TinyASR never guesses
  the language and each pack covers a few. `voiceInputLanguage` (Settings →
  Features → Voice input, or `VOICE_INPUT_LANGUAGE`) picks it; empty is English.
  `tinyasr.catalog.ts` owns the list of packs and their languages, as the
  library's demo page offers them: English comes from `en-ru-uk` only (other
  packs that carry English keep it for English words said inside their own
  language), and a language in two packs is taken from the first. A plain
  language ("zh", "uz") takes its pack's first variant.
- **Every file is pinned** by revision, size and SHA-256: the module from the
  library's GitHub commit, Silero VAD and the packs from the Hugging Face
  revision. Packs stay gzip-compressed on disk and are unpacked in memory when
  loaded.
- **The old model is deleted** from `speech/` the first time TinyASR starts, to
  give back its 731 MB.

## Consequences

- First use of Voice input downloads about 36 MB instead of 731 MB; each
  further language adds about 35 MB, downloaded when the owner first dictates
  in it.
- Memory while recognizing is about 200 MB instead of about 1.2 GB.
- English accuracy is close to Parakeet's but not equal: on the clips we
  measured TinyASR missed two hard words that Parakeet got.
- Local calls still hear English only, because their voices speak English;
  they use the English pack whatever Voice input's language is.
- Calls still find speech with Silero through `transcribe-cpp`, because
  TinyASR does not expose per-frame speech chances, which
  `providers/local.listener.ts` needs to take turns. TinyASR's own end-of-turn
  detection could replace both later.
- A crash in the WebAssembly module ends the worker, not the app; the next use
  starts a new one.

## Alternatives considered

- **Native TinyASR through its C API** (cargo build plus an FFI binding). Faster
  with threads, but a Rust toolchain in the image build and a native addon to
  keep working on every platform.
- **The multi-threaded WebAssembly build.** Needs shared memory and helper
  workers that set their own stack and thread-local storage; not worth it while
  one thread is fast enough.
- **Detect the language with `tinylid`.** Works only among packs already on
  disk, so a first sentence in a new language would wait for a 35 MB download;
  a setting is predictable.
- **Keep Parakeet as a fallback.** Nothing needs it: TinyASR covers English, and
  keeping it would keep the 731 MB download path alive.
