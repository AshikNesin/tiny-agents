---
"tiny-agents": minor
---

Where the sandbox runs is now a plugin, and the sandbox can run on an Instabox machine. A plugin offers a place (`SandboxPlace` in `apps/web/src/server/api/sandbox/sandbox-place.ts`) with its own settings, and the core asks the chosen one for the machine, knowing none by name. Your VM, the MicroVM and Instabox are the three plugins; saved VM settings read the same. To use Instabox, choose it under Settings → Features → Sandbox, "Where it runs", and paste an API key (sealed like the other keys). The app finds or creates the named machine, wakes or starts it before each new SSH connection, waits while it is busy, and logs in with a fresh SSH token, pinning the host key Instabox reports with it. See `docs/guides/instabox-sandbox.md` and ADR 0071.
