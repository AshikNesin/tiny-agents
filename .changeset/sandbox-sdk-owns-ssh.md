---
"tiny-agents": patch
---

The SSH layer moved into the sandbox SDK: `packages/sandbox-sdk/src/ssh/` and `shell.ts`, exported as `@tiny-agents/sandbox-sdk/ssh`. `@tiny-agents/sandbox` now depends on the SDK and re-exports the same names from its root, so no app import changed. The SDK imports no other `@tiny-agents` package, and its root also exports `sshMachine`, so another project needs only `@tiny-agents/sandbox-sdk`. Behaviour is unchanged.
