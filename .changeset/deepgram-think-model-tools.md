---
"tiny-agents": patch
---

Fix Deepgram voice calls that failed every reply with `FAILED_TO_THINK`: OpenAI refuses function tools on GPT-6 Luna through Deepgram, so calls now default to `gpt-5.4-mini`, and a saved GPT-6 Luna choice moves to it automatically.
