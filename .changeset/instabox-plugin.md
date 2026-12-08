---
"tiny-agents": minor
---

The sandbox can run on an Instabox machine. It is built in: choose Instabox under Settings → Features → Sandbox, "Where it runs", and paste an API key (sealed like the other keys). The app finds or creates the named machine, wakes or starts it before each new SSH connection, waits while it is busy, and logs in with a fresh SSH token, pinning the host key Instabox reports with it. No core file knows Instabox: the `instabox-sandbox` plugin folder offers a sandbox place through the socket in ADR 0071, and the machine itself is `@tiny-agents/sandbox-sdk/instabox` (ADR 0072), so other projects can use it without the app. See `docs/guides/instabox-sandbox.md`.
