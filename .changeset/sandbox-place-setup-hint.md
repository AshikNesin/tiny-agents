---
"tiny-agents": patch
---

The computer's setup hint and the sandbox browser's live-view hint now come from the chosen sandbox place, so they say what that place still needs. With exe.dev or Instabox chosen and no token or key saved, they say "The sandbox runs on exe.dev but has no API token. Add it in Settings → Features → Sandbox." (or the Instabox wording) instead of asking for a sandbox host. `SandboxPlace` in `packages/sandbox/src/place.ts` replaces `configured()` with `setupHint()`, which returns that text or nothing; `settingsPlace` answers it with its settings error, and the VM place keeps "Set the sandbox host in Settings → Features.". The core reads it through `sandboxSetupHint` in `apps/web/src/server/api/sandbox/sandbox-host.ts`.
