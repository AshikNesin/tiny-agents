---
"tiny-agents": patch
"@groot/web": patch
---

A task the owner has just started stays started when its schedule goes wrong again at the same moment. Before, it could jump back to "to do". Every status in the app now changes in one step that first checks the current one, so a late result cannot undo a stop.
