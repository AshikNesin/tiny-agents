---
"tiny-agents": minor
"@tiny-agents/agent": minor
"@tiny-agents/sandbox": minor
"@tiny-agents/sandbox-sdk": minor
---

Complete Vault v2 proxy custody, tool consolidation, and master-key storage (ADR 0079):

- Add pure-Node X.509 local CA (`generateLocalCa`) and `tlsIntercept: true` HTTPS `CONNECT` credential substitution to `startEgressProxy`, plus host-mediated read-only SSH signing via `startSshAgentProxy` (`SSH_AUTH_SOCK`).
- Wire TLS CA trust and `SSH_AUTH_SOCK` into `sandbox` `exec`, and add `vault.ref(handle)` (`⟦vault:handle⟧`) exit substitution to `codemode` `sandbox.fetch`.
- Add the consolidated deferred `vault` tool (`search`, `bind`, `fill`, `request`, `capture`) to `createVaultToolkit`.
- Add the OS Keychain (macOS) / Secret Service (Linux) / DPAPI (Windows) master-key storage cascade for `SECRETS_KEY` with automatic fallback to `0600` `secrets.json` (`SECRETS_DISABLE_OS_KEYCHAIN=1` to opt out).
