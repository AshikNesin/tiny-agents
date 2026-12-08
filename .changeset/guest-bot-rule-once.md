---
"tiny-agents": patch
---

The rule that a guest opens a bot only when it is shared with them now exists once: `isGuestAccount`, `resolveViewer` and `canOpenBot` in `people/access.ts` are synchronous reads, and `granted` in `people/live-access.ts` calls `canOpenBot` instead of repeating its queries. `guest.guard.ts`, `people.service.ts` and `canReachUpload` call them without awaiting. Behaviour is unchanged.
