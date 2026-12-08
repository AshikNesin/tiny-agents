---
"tiny-agents": patch
---

The vault now refuses, or asks the owner, when it can't tell which bot a conversation belongs to. `who` in `apps/web/src/server/api/vault/vault.broker.ts` used to treat a failed or empty owner lookup as an attended, unshared chat, so a shared bot's key with approval "allowed" could be used without asking the owner, and a routine run could use an item that is kept from unattended use. Such a conversation now counts as unattended and shared.
