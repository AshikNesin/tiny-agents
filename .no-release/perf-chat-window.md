# No release: linear chat derivation and tail-only windowed chat reads

`packages/agent/src/transcript.ts` now derives a transcript in one linear pass instead of a quadratic scan per user message, and `packages/agent/src/engines/pi.ts` loads only the newest history entries for a windowed chat watch. `@tiny-agents/agent` is private and the observable behaviour of the runtime and API is unchanged; no published package, migration or `.groot/` file changes.
