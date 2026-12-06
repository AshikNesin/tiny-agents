---
"tiny-agents": patch
---

Bot hand-offs move out of `code.store.ts` into `code.handoffs.ts`. `startHandoff` holds the claim, start and drop-on-failure steps. `armHandoff` holds the adopt or reopen steps for a bot's send, and the undo when the send is refused. `code.bots.ts` calls each verb once. The bot's run is now recorded after its hand-off is marked started, so a run that fails to record no longer leaves a start that cannot be retried. No visible change.
