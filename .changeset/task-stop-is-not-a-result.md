---
"tiny-agents": patch
---

Stopping a task's reply no longer marks the half-written text as its result or posts it to the bot's chat: the earlier result stays, or the task says it was stopped. A task whose start the bot never received sends the whole request again when you reply, and a task whose result was not saved before a restart is settled when the app starts.
