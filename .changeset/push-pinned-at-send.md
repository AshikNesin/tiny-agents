---
"tiny-agents": patch
---

Web Push checks a device's endpoint again each time it sends, not only when the device registers. `pushFetch` (`apps/web/src/server/api/notifications/push.store.ts`) resolves the endpoint's host, refuses a private address, and connects only to the address it checked, through the shared outbound guard. A push service whose name later resolves to an internal address no longer receives the server's POST there. Both the notification channel and the device test send through it.
