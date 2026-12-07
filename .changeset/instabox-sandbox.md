---
"tiny-agents": minor
---

The sandbox can run on an Instabox machine. Choose Instabox under Settings → Features → Sandbox, "Where it runs", and paste an API key (sealed like the other keys). The app finds or creates the named machine, wakes or starts it before each new SSH connection, and logs in with a fresh SSH token, pinning the host key Instabox reports with it. The shell, files, browser, live view, desktop and terminal tabs work as on any sandbox host, because only the machine below the one connection changed (`instaboxMachine` in `packages/sandbox/src/instabox/machine.ts`). See `docs/guides/instabox-sandbox.md` and ADR 0071.
