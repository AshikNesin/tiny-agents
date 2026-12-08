---
"tiny-agents": minor
---

The sandbox can run on an exe.dev VM, set up from an API token alone. Choose exe.dev under Settings → Features → Sandbox, "Where it runs", and paste the token (sealed like the other keys). The app uses the VM tagged `tiny-agents`, or creates one, resumes it if it is paused, registers an SSH key derived from the token for that one VM, and connects to `<vm>.exe.xyz`. No core file knows exe.dev: the `exedev-sandbox` plugin folder offers a sandbox place through the socket in ADR 0071, and the machine is `@tiny-agents/sandbox-sdk/exedev` (ADR 0072). See `docs/guides/exedev-sandbox.md`.
