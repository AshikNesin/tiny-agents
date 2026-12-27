---
"tiny-agents": patch
---

Remove unsupported `reasoning_mode` from OpenAI presets in `DEEPGRAM_THINK_PRESETS` (fixes `FAILED_TO_THINK` on Deepgram voice calls with `open_ai/gpt-6-luna` and `open_ai/gpt-5.4-mini`) and append `THINK_REQUEST_FAILED` upstream detail to `FAILED_TO_THINK` errors in `deepgram.ts`.
