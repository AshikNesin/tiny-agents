---
"tiny-agents": minor
"@groot/web": minor
---

You can add your own plugins to a running server. A folder in `plugins` inside the data directory with a `plugin.ts`, a `web.tsx` or both shows up in Settings, Plugins with its source. Nothing in it runs until you approve it, and any change to its files waits for your approval again. An approved server half answers at `/api/v1/p/<id>/`, and an approved page half adds its links and pages after a reload. `docs/guides/your-own-plugin.md` has a worked example (ADR 0125).
