---
"tiny-agents": minor
---

Sandbox SSH key in Settings. With no `SANDBOX_SSH_KEY_FILE` or `SANDBOX_SSH_KEY`, the app makes its own SSH key, sealed with `SECRETS_KEY`. Settings → Features → Sandbox shows the public key to add to `~/.ssh/authorized_keys` on the VM. Tailscale SSH still works with no key.
