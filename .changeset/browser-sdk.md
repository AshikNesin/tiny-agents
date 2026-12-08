---
"tiny-agents": minor
---

A browser SDK, `@tiny-agents/browser-sdk` (`packages/browser-sdk`), drives a browser from any project, wherever it runs. `openLocalBrowser()` starts Chromium on this machine, `connectBrowser({ cdpUrl })` attaches to any CDP endpoint (with optional headers, a live-page URL and a close hook), and `openSandboxBrowser(box)` from `@tiny-agents/browser-sdk/sandbox` installs and starts Chrome on a sandbox. Each returns the same `Browser`, with snapshots and refs, clicks, typing, tabs, screenshots and secret fills, and private addresses are refused. The browser driver moved there from `packages/sandbox`, and the forwarding server is now `@tiny-agents/sandbox-sdk/ssh`'s `createForwardingServer`. The app's browser works as before. Design: issue #734.
