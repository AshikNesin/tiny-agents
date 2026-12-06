---
"@tiny-agents/sandbox": patch
---

The sandbox SSH key the app makes is always one it can read back. `generateSshKey` in `packages/sandbox/src/ssh/keys.ts` makes another when ssh2 writes a malformed ed25519 key, which it does for about one key in 256, so Settings no longer shows no key, or refuses to save one, after an unlucky first try.
