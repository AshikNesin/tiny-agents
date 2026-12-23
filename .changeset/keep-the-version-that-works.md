---
"tiny-agents": patch
"@groot/web": patch
---

When a bot writes a plugin that fails to load, the version before it now keeps running until the bot has fixed it, also across a restart. Before, only a file that did not parse was held back.
