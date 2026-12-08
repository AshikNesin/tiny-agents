---
"tiny-agents": patch
---

A connection's own header item is now written and deleted by the vault: `saveOwnedItem` and `deleteOwnedItem` in `vault.owned.ts` run inside the caller's transaction with the local backend, pick the free `mcp-<slug>` handle, compute the policy digest, write the audit row and clear the Vault's candidate cache. `connection-secrets.ts` passes only the connection's name, slug, host and value and records the item id on its row, and `connections.service.ts` and `vault.import.ts` no longer clear the cache after a connection's item changes. `vaultItemsChanged` moved to `vault.admin.views.ts` beside the cache it clears, and `createItem` and `createAppCredential` in `vault.admin.service.ts` share `createInBackend` for the backend check, the digest and the create. Behaviour is unchanged.
