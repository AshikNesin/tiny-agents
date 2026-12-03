---
"tiny-agents": minor
"@groot/core": minor
"@groot/shell": minor
---

Fewer env variables. Pushover keys, the TinyFish key, the browser's private hosts, language and time zone, the sandbox outbound allowlist, the desktop size and packages and the bots' time zone move to Settings (Notifications and Features), sealed with `SECRETS_KEY`; their old env variables still work and win. `TZ` is now only the fallback for the bots' time zone. `RP_ID` defaults to the host of `ORIGIN`, so it no longer needs to be set. **Breaking.** `BROWSER_IDLE_MINUTES` and `COMPUTER_IDLE_MINUTES` are gone (fixed at 10 minutes), and the unused `CLOUDFLARE_*` and `DEFAULT_MODEL` are no longer read. Core adds `readPushoverCredentials()`; shell's `NotificationSettings` takes a `pushoverSetup` node.
