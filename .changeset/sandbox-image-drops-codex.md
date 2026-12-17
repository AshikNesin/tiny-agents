---
"tiny-agents": patch
---

The local sandbox image no longer installs OpenAI's Codex CLI, which nothing used; it still installs `gh`. `CODEX_VERSION` and `SANDBOX_CODEX_VERSION` are gone.
