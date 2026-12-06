---
"@tiny-agents/sandbox": patch
"tiny-agents": patch
---

The MicroVM sandbox and `pnpm sandbox` now make their SSH keys with `generateSshKeyPair` (`packages/sandbox/src/ssh/keys.ts`), which makes another key when ssh2 writes one it cannot read back, so they no longer start with an unreadable key about one time in 256.
