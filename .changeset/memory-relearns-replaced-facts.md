---
"tiny-agents": patch
---

A bot's memory can learn a fact again after it was replaced, expired or archived. `add` in `apps/web/src/server/api/memories/memories.ledger.ts` used to skip any older row with the same text when capture or the bot's remember tool wrote it. So "prefers tabs", then "prefers spaces", then "tabs again" left the bot believing spaces, and an expired fact could never be saved again. Now only a memory the owner deleted is kept out, and the older row comes back with the new details. The remember tool (`memories.store.ts`) reports such a fact as saved, not as a duplicate.
