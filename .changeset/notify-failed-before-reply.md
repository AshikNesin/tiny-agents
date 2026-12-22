---
"tiny-agents": patch
---

A chat message that fails before the bot writes anything now sends the "reply failed" notification. Before, the push was only sent when the failure landed on a reply the bot had started (`runNotificationsStep` in `notifications.wiring.ts`).
