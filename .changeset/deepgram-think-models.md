---
"tiny-agents": patch
---

Fix Deepgram Voice Agent calls to match Deepgram's current protocol and model catalog: replace retired models in `DEEPGRAM_THINK_PRESETS` and migrate saved retired IDs on read in `calls.settings.ts`, connect to the documented `agent.deepgram.com` Voice Agent endpoint, wait for `Welcome` before sending `Settings` (and fail fast on pre-ready `Error` frames), surface non-benign voice line errors as call warnings, and space consecutive complete utterances in Deepgram captions.
