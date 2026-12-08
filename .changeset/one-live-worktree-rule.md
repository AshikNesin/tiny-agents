---
"tiny-agents": patch
---

`threadWorktree` in `code.projects.ts` is now the one place that decides a thread has a live worktree, and it returns the thread narrowed to `LiveThread`. Publishing (`publish`), pushing the base (`pushBase`) and Auto-fix passes (`contextOf` in `pulls.passes.ts`) ask it instead of checking the row themselves, so an archived thread is refused the same way everywhere: 404, "Its worktree went when the thread was archived. Unarchive it first." Publishing an archived thread used to answer 400 with other words, and a pass stopped with a third wording.
