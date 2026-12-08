---
"tiny-agents": patch
---

The Instabox, exe.dev and MicroVM machines in the sandbox SDK share one readiness helper, `packages/sandbox-sdk/src/ready.ts`: `singleFlight` lets callers of `ready()` share one preparation, and `pollUntil` polls a machine's state until it is up or its deadline passes, with an injected clock. Each machine keeps its own states, wake handling and error messages.
