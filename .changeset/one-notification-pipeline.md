---
"tiny-agents": patch
---

Notifications run through one pipeline whichever channel delivers them, so a notification already sent through Pushover is not sent again on the phone after a restart when the owner has switched to the phone app. `packages/core/src/notification/notification.service.ts` holds the pipeline; Pushover and the phone app are its channels.
