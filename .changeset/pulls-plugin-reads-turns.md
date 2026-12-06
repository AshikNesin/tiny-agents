---
"tiny-agents": patch
---

The pulls plugin's own `start` (`pulls.plugin.ts`) now re-arms the PR reconcilers and reads turn ends from the Code hub, as the reviews plugin does. `startCode` in `code.boot.ts` no longer imports pulls. No visible change.
