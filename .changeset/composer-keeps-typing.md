---
"tiny-agents": patch
---

The Code composer keeps what you type while a message is still sending. It used to clear the whole box once the send finished, losing anything typed in between; it now takes out only what was sent (`unsentText` in `apps/web/src/client/lib/composer-draft.ts`).
