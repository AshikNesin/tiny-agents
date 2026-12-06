---
"tiny-agents": patch
---

Renaming and deleting a Code thread are now one call each in `code.lifecycle.ts` (`renameCodeThread`, `deleteCodeThread`). Each makes the harness call, writes the row and refreshes the list. The route no longer writes `code_threads` itself. No visible change.
