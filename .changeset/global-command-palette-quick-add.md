---
"tiny-agents": patch
---

Upgrade the global command palette (`CommandPalette` in `apps/web/src/client/components/shell/CommandPalette.tsx` and `useSearchCommandGroups` in `apps/web/src/client/components/shell/search-commands.ts`) with free-text quick actions to hand over work to a bot (automatically or via an inline bot picker) or add a quick to-do with live parsed due date and priority pills (`parseQuickTask`), and sort "Needs you" items to the top of results.
