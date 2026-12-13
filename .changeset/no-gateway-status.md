---
"tiny-agents": patch
"@tiny-agents/code": patch
"@groot/core": patch
---

When GitHub, an outside worker or another service refuses, the app now answers 424 with that service's reason instead of 502. Cloudflare replaced every 502 with its own "Bad gateway" page, so the reason never reached the screen.
