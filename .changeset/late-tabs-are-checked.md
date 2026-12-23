---
"tiny-agents": patch
"@tiny-agents/browser-sdk": patch
"@groot/web": patch
---

A bot's click on a link that opens a new tab now waits for that tab, and a tab that opens late at a private address is closed. Before, a tab that took longer than half a second to appear was not checked. The browser guard also stops waiting on a tab as soon as it closes, and the T3 Code client no longer builds its fetch while the app is still loading.
