---
"tiny-agents": minor
"@groot/core": minor
"@groot/shell": minor
---

Fewer env variables. Pushover keys, the TinyFish key, the browser's private hosts, language and time zone, the sandbox outbound allowlist, the desktop size and packages and the bots' time zone move to Settings (Notifications and Tools), sealed with `SECRETS_KEY`; their old env variables still work and win. `RP_ID` defaults to the host of `ORIGIN`, so production needs only `ORIGIN`. `BROWSER_IDLE_MINUTES`, `BROWSER_PROFILES_DIR`, `COMPUTER_IDLE_MINUTES` and the unused `CLOUDFLARE_*` and `DEFAULT_MODEL` are gone. Core adds `readPushoverCredentials()`; shell's `NotificationSettings` takes a `pushoverSetup` node.
