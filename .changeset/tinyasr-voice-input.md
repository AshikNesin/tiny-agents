---
"tiny-agents": minor
---

Voice input now understands 75 languages. It runs Telegram's TinyASR instead of Parakeet: the first use downloads about 36 MB instead of 731 MB, and it needs about 200 MB of memory instead of about 1.2 GB. Pick the language in Settings → Features → Voice input (or `VOICE_INPUT_LANGUAGE`); empty is English. Each new language downloads its own model of about 35 MB. The old 731 MB model is deleted from `speech/` the first time the new one starts. Local voice calls hear through TinyASR too, still in English.
