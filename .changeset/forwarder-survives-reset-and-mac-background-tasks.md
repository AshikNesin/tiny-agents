---
"tiny-agents": patch
---

A browser client that resets its connection to the VM's CDP forwarder no longer crashes the server, and a client that hangs up while the forwarder dials the VM no longer leaves the channel open. On a Mac, the local sandbox's background commands (`exec` with `background` or `yield_ms`, and the `process` tool) run again: macOS has no `setsid`, so they now start as their own process group there instead of failing at once.
