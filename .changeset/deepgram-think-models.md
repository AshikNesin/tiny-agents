---
"tiny-agents": patch
---

Replace retired Deepgram Voice Agent think models in `DEEPGRAM_THINK_PRESETS` with supported live models and migrate previously saved retired model IDs on read in `calls.settings.ts`. Also surface non-benign voice line errors as call warnings instead of silently ignoring them, and space consecutive complete utterances in Deepgram captions.
