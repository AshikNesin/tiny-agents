---
"tiny-agents": patch
---

A live session's `lastActivity` is now `readonly` on `LiveEntry` in `packages/sandbox/src/live-sessions.ts`, and only the live sessions write it. Agent activity is stamped through the new `agentTouch`, which `tabOf` and `acquire` in `browser-sessions.ts` and `actionTurn` in `computer-sessions.ts` call instead of writing the field. `LiveComputer` extends `LiveEntry` instead of redeclaring its fields. The live route tests advance a manual clock instead of setting `lastActivity` by hand.
