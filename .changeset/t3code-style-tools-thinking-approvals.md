---
"tiny-agents": patch
---

Revamped the chat thinking, tool call, and approval card UI in `apps/web/src/client/components/chat-message/` and `apps/web/src/client/components/ui/trace.tsx` to match T3 Code's clean, flat design. Tool calls now render as a flat vertical activity stream with crisp two-tone action/target labels, right-aligned durations and chevrons, and indented monospace key-value arguments and formatted JSON output with no boxed code cards. Thinking rows collapse into a single muted preview line without double nesting, and approval, vault, credential, and takeover cards share a compact header, recessed payload surface, and right-aligned primary actions.
