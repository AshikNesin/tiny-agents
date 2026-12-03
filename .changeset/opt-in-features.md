---
"tiny-agents": minor
---

Opt-in features for small servers. Sandbox, Browser, Computer, Web search and Voice input are switches in Settings → Features, all off on a new install. When one is off, its tools are not loaded, their routes say where to turn them on, and nothing starts. The sandbox host, user and port move there too (`SANDBOX_HOST`, `SANDBOX_USER` and `SANDBOX_PORT` still work and win). On the first boot of a server that ran before, the app turns on Browser and Voice input, Sandbox and Computer when a sandbox host is set or `SANDBOX_PROVIDER=microvm`, and Web search when a TinyFish key is set, and saves `tiny-agents-vm` as the sandbox host where production used that default. **Breaking.** Production no longer falls back to the sandbox host `tiny-agents-vm` or to a built-in Sentry DSN: Sentry starts only when `SENTRY_DSN` is set. The Android app hides the mic when Voice input is off.
