---
"tiny-agents": patch
---

Auto-fix now lives in the pulls feature: `code.autofix.ts`, `code.passes.ts` and `code.yolo.ts` moved to `pulls.autofix.ts`, `pulls.passes.ts` and `pulls.yolo.ts`, and the Auto-fix defaults (`DEFAULT_AUTOFIX`, `AutofixSettings`) moved to `code.projects.ts` beside the other project settings. Code no longer calls into pulls when the owner writes, or a thread is archived or deleted: `code.turns.ts` and `code.lifecycle.ts` announce a `ThreadChange` on the Code hub (`threadChanged` in `code.hub.ts`), and the pulls plugin hears it (`readThreadChanges` in `pulls.service.ts`), awaited at the same point as before. The GitHub webhook in `code.webhook.ts` still arms the pulls reconciler directly. Behaviour is unchanged.
