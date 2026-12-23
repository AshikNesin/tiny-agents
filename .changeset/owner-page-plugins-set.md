---
"tiny-agents": patch
"@groot/web": patch
---

The app's own tests no longer depend on the order their files run in: the list of your own page plugins is now set as a whole at startup, so a test can put it back. Nothing you see in the app changes.
