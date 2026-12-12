---
"tiny-agents": patch
"@tiny-agents/agent": patch
---

An approval card for a tool the bot runs through `call_tool` names that tool ("wants to update own instructions"), not "call a tool". Its **Always allow** now allows that tool. Before, it saved a permission for `call_tool`, which the gate never checks for the tools it runs, so the bot kept asking.
