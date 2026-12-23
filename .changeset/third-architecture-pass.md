---
"tiny-agents": patch
"@groot/web": patch
"@tiny-agents/agent": patch
"@tiny-agents/sandbox": patch
"@tiny-agents/t3code": patch
---

Tidying with nothing new on screen. One module now writes and reads the
envelope around a bot-to-bot message (`peer-envelope.ts`), so a change to its
wording cannot leave the reader behind. If you wrote your own plugin and it
imports `asksOwner` from the T3 Code contract or `RoutineTrigger` from the
routines contract, import them from `~/shared/machines/handoff` and
`~/shared/machines/routine-run` instead.
