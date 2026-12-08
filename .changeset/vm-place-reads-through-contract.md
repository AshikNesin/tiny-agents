---
"tiny-agents": patch
---

`SandboxPlace`'s `publicKey`, `editor` and `prepare` (`packages/sandbox/src/place.ts`) now receive the same settings input as `target` and `setupHint`, and that input (`PlaceSettings`) also gives `stored(key)` and `save(key, value)`. The core builds it with `placeSettings` in `apps/web/src/server/api/options/place-settings.ts`. The VM place (`apps/web/src/server/api/vm-sandbox/vm-sandbox.place.ts`) reads its host, port, user and saved key only through it, and saves the SSH key it makes through `save`, so it no longer imports the option store. Behaviour is unchanged: it still keeps a saved key it cannot read instead of replacing it.
