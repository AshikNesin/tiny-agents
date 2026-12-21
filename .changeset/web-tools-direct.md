---
"@tiny-agents/agent": patch
---

Web tools (`web_search`, `web_fetch`, `http_request`) are direct again, so strict providers such as Groq no longer fail a turn with "attempted to call tool 'web_search' which was not in request.tools" (ADR 0118).
