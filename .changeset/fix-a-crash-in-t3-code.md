---
"tiny-agents": minor
"@groot/web": minor
"@groot/shell": minor
---

A crash anywhere in the web app now shows one clear error screen with Reload, Go home and the technical details, and names a plugin that caused it so you can switch it off. With T3 Code connected, the owner can press Fix in T3 Code to send the crash with its context and follow the thread. The same crash is sent only once, and query strings, tokens and quoted text are removed first (ADR 0130). `apiClient.onFailure` reports failed requests.
