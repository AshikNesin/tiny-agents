---
"groot-mobile": minor
---

Tasks follows the server's new Home: four tabs (Needs you, Activity, To-dos, Scheduled), where Needs you shows only what waits on you and its count is the server's `needsYou`, also used for the drawer badge. Approvals and questions are answered on the card, a due to-do has Done and Tomorrow, and every ask can be snoozed with Later (kept on the server) and brought back. Activity holds unread updates, running work, and folded Ideas and Done. Opening a task marks it seen. A schedule that failed once says so quietly; one that failed twice or needs you says it is in Needs you. Reads the new `GET /tasks` shape (`tasks`, `asks`, `needsYou`; `phase`, `ask`, `unread`, `snoozedUntil` on a task) and a routine's `lastTrouble`.
