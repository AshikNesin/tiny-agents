---
"tiny-agents": minor
"@tiny-agents/agent": minor
"@tiny-agents/sandbox-sdk": minor
---

Add Vault v2 improvements (ADR 0079): an ambient `vault_manifest` prompt section with searchable `vault_list`, atomic `field: "login"` (+ optional `include_totp`) browser autofill, risk-tiered auto-allow for host-bound read-only (`GET`/`HEAD`) `api_key` requests, `bindVaultSecretsToProxy` for zero-custody proxy binding, fail-closed rejection of unrecognized `ta_ph_*` placeholders, and multi-encoding (including hex) secret redaction across both the egress proxy and `secretRedactor`.
