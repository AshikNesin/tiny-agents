---
"tiny-agents": patch
---

Set `reasoning_mode: "none"` on OpenAI reasoning presets (`open_ai/gpt-6-luna` and `open_ai/gpt-5.4-mini`) in `DEEPGRAM_THINK_PRESETS` so Deepgram Voice Agent Chat Completions requests with function tools do not conflict with the model's default `reasoning_effort`.
