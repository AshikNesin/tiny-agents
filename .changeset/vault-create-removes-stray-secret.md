---
"tiny-agents": patch
---

Creating a vault item no longer leaves a stray secret behind when its row can't be saved. `createItem` in `apps/web/src/server/api/vault/vault.admin.service.ts` stores the secret first and then the item; when two creates with one handle ran at once (a double submit, or two credential requests for one host), the second row failed on the unique handle and its secret stayed in the vault as an unlinked value, or as an extra 1Password item. The secret is now removed when the row fails, and a taken handle answers 409 "Handle … is taken".
