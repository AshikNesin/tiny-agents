---
"tiny-agents": patch
---

The GitHub App webhook in `code.webhook.ts` no longer calls the pulls reconciler itself. It tells the listeners registered with `hearPullChanges` which pull requests a delivery touched, and the pulls plugin registers one in its `start()` (`hearPullWebhooks` in `pulls.reconcile.ts`), which arms the reconcile five seconds later as before. The endpoint stays where it is. A new R11 lint rule in `scripts/lint/boundaries.ts` keeps files under `api/code/` from importing `api/pulls/` or `api/reviews/`.
