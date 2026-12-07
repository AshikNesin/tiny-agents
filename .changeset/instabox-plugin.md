---
"tiny-agents": minor
---

The sandbox can run on an Instabox machine, through the `@tiny-agents/instabox` plugin (`packages/instabox`). It is installed in this build: choose Instabox under Settings → Features → Sandbox, "Where it runs", and paste an API key (sealed like the other keys). The app finds or creates the named machine, wakes or starts it before each new SSH connection, waits while it is busy, and logs in with a fresh SSH token, pinning the host key Instabox reports with it. No core file knows Instabox: the package offers a sandbox place through the socket in ADR 0071. See `docs/guides/instabox-sandbox.md`.
