---
"tiny-agents": patch
"@tiny-agents/agent": minor
---

Bots now see `code_start` directly, next to `exec`, instead of behind the tool directory, so they hand coding work to T3 Code more reliably. `code_read` and `code_list` are removed; the hand-off card shows the same state. The code rules are cut to the judgment calls: write a full brief, and relay T3 Code's questions with `code_send`.
