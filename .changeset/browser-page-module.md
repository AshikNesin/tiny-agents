---
"tiny-agents": patch
---

The browser toolkit's tools reach the page through one `createBrowserPage` in `packages/agent/src/toolkits/browser-page.ts`, as the computer toolkit does through `computer-desktop.ts`. It resolves the conversation's target, takes the read or action turn, keeps the page baseline with its cap, says what changed after an action, forgets the baseline after a new tab or a tab switch, hides typed text, and turns an error into a failed result. `browser_fill_secret` and `browser_enter_code` now take this module instead of the raw sessions, and refresh the baseline after they fill, so the next action's "Changed on the page" no longer lists what the fill changed.
