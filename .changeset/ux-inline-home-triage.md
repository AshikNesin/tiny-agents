---
"tiny-agents": patch
---

Polished inline triage in the Home "Needs you" inbox (`apps/web/src/client/pages/tasks/Tasks.tsx`, `apps/web/src/client/pages/tasks/TaskWaits.tsx`, `apps/web/src/client/pages/tasks/task-ui.tsx`, and `apps/web/src/client/components/HandoffSummary.tsx`). Waiting items now render as cohesive triage cards with compact inline Approve/Deny/Always allow actions for tool and vault approvals, quick option chips plus an inline reply input and Send button for bot questions, inline reply and stop actions for T3 Code hand-offs (both standalone and task-attached), optimistic removal once resolved, and a clean click-through link to open the full task or chat.
