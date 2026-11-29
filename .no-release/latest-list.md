# No release: one latest-request-wins list loader

The bots store's hand-rolled request counter, waiter map and in-flight patch
log move into `apps/web/src/client/lib/latest-list.ts`, which the store now
calls. `loadBots` answers every caller the same way it did, so nothing a user
or a published package sees changes.
