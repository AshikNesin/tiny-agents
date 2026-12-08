---
"tiny-agents": patch
---

Instabox's machine moved into the sandbox SDK as `@tiny-agents/sandbox-sdk/instabox`, so other projects can open an Instabox box with `createSandbox(instaboxMachine(...))`. Its Settings and plugin are now the app folder `instabox-sandbox/`, and the `@tiny-agents/instabox` package is gone (ADR 0072).
