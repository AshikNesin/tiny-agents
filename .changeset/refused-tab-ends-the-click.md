---
"tiny-agents": patch
"@tiny-agents/browser-sdk": patch
"@tiny-agents/chrome-extension": patch
---

When a bot in your own Chrome clicks a link to a site you blocked, the click now ends as soon as the extension has closed the new tab. Before, the bot waited five seconds for a tab that was already gone. Reload the extension to get this.
