---
"tiny-agents": minor
---

Add Deepgram's Voice Agent API as a second voice call provider behind a provider picker in Settings → Features. Call audio for it runs through a ticketed WebSocket relay in the `calls` plugin (`/api/v1/calls/ws`), so the Deepgram key stays in the vault; the GPT-Live path is unchanged.
