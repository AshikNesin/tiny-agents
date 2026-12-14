---
"tiny-agents": patch
---

Fix reading and shell rough edges a UI audit found.

- Tables in chat keep words whole and scroll sideways on a narrow screen, and wide code and tables show an edge shade while there is more to scroll (`apps/web/src/client/app.css`).
- The jump-to-latest button sits at the transcript's end edge instead of over the text (`apps/web/src/client/components/Transcript.tsx`).
- A phone's page header shows "N need you", linking to Home, whenever something waits on the owner (`NeedsYouPill` in `apps/web/src/client/components/shell/NavButton.tsx`).
- Settings → Account has Appearance and Sign out (`apps/web/src/client/components/AccountSection.tsx`).
- ⌘/ opens one Keyboard shortcuts sheet with the global keys, the message box's keys and the page's own keys; it is also in the account menu and the command palette (`ShortcutsDialog` in `apps/web/src/client/components/keys.tsx`).
