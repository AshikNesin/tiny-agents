---
"tiny-agents": patch
"@groot/web": patch
"@tiny-agents/agent": patch
---

"Always allow" and "Allow for every bot" on an approval card for a tool called from a `codemode` script now allow that tool. Before, they allowed `codemode` itself, which already ran without asking, so the same tool asked again on the next script. A choice made on such a card before this fix saved nothing useful and is not migrated: choose it once more.
