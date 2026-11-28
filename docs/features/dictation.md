# Dictation: voice input in the composers

The mic button in a bot chat composer and a Code composer turns speech into
text at the caret. It is English only and runs on the server's own CPU: no
API key, and no audio leaves the server.

## How it works

1. The button asks `POST /api/v1/dictation/ticket` for a one-use ticket and
   opens `/api/v1/dictation/ws?ticket=…` (`dictation.ws.ts`).
2. The server loads the model and reports `loading` events with a percent.
   The first use downloads Parakeet Unified English 0.6B (Q8_0 GGUF, 731 MB,
   SHA-256 checked) into `speech/` next to the agent database; after that a
   load takes under a second (`dictation.engine.ts`).
3. On `ready` the browser opens the mic, averages it down to 16 kHz and sends
   16-bit PCM frames. `transcribe-cpp` streams them through the model and the
   server answers each frame with `text` (committed plus tentative words).
4. Stop sends a `finish` text frame; the server flushes the stream, sends
   `done` with the final text and closes. A session stops at ten minutes.

The Android app does the same from `feature/chat/Dictation.kt`: `AudioRecord`
captures 16 kHz PCM16 and streams it to the same socket after `ready`.

The composer is read-only and Send is disabled while voice input runs. The
wire events are `DictationServerEvent` in `apps/web/src/shared/api/dictation.ts`.

## Files

```
apps/web/src/server/api/dictation/          # ticket route, WebSocket, model engine
apps/web/src/client/components/DictationButton.tsx  # useDictation + the mic button
apps/web/src/client/lib/dictation.ts        # event parsing, transcript splice, PCM16
tests/server/routes/dictation.ws.test.ts    # the socket with a fake engine
.agents/skills/verify-tiny-agents/journeys/dictation.mjs  # real model, fake mic
```

The design follows AgentsInTheCloud and the model choice follows Hex; see
`CREDITS.md`.
