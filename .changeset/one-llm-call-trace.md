---
"tiny-agents": patch
---

The auto-review classifier and side calls (chat titles, memory, code naming) now record their trace row through one function, `startLlmCall` in `apps/web/src/server/api/traces/traces.calls.ts`, which times the call and turns its stop reason or thrown error into the row's outcome. What each row holds is unchanged.
