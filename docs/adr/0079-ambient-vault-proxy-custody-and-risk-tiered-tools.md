# ADR 0079: Ambient vault manifest, hardened proxy custody, and risk-tiered approvals

- Status: **accepted** (builds on [0015](0015-one-secrets-subsystem.md), [0058](0058-secrets-reach-the-sandbox-through-trusted-paths-only.md), [0078](0078-tiered-sandbox-proxy-secrets-and-event-driven-tools.md)); decisions 4 and 5 (proxy custody, the local CA, the SSH agent proxy) and the `bind` action of decision 6 are removed: the proxy was never wired into the app, so `vault(action: "bind")` always failed. The rest of decision 6 followed: the app never gave the `vault` tool its fill, request and capture sinks, so those actions always failed too, and `search` repeated `vault_list`. The `vault` tool is removed; `vault_list`, `browser_fill_secret`, `computer_fill_secret`, `request_credentials` and `browser_save_secret` do each job.
- Date: 2026-12-10

## Context

`tiny-agents` already keeps secret values out of the model context behind opaque
handles, but using the vault still imposes avoidable token and interaction costs:

1. **Discovery round-trips:** Bots must call `vault_list` before they know which
   handles exist, spending a turn and schema/output tokens on every session.
2. **Multi-turn browser sign-ins:** `browser_fill_secret` only accepted a single
   field (`password` or `username`), forcing extra calls for combined login forms
   or login + TOTP forms.
3. **Approval fatigue on safe reads:** `per_conversation` API keys still prompted
   on host-bound, read-only `GET`/`HEAD` requests even though the credential never
   leaves the server and cannot reach any host outside `allowedHosts`.
4. **Proxy sentinel and encoding hardening:** The host egress proxy introduced in
   ADR 0078 needed fail-closed rejection of unrecognized/revoked `ta_ph_*`
   placeholders, multi-encoding response scrubbing (base64, base64url, hex, URL,
   JSON-escaped), and a first-class `VaultBroker` binding helper.

## Decision

1. **Ambient vault manifest (`VAULT_SECTION_KEY`):** `createVaultToolkit` injects a
   compact, one-line-per-item manifest (capped at 25 inline items) directly into
   the prompt when the bot has permitted handles, and adds `query` filtering to
   `vault_list` for larger vaults.
2. **Atomic login + TOTP browser fill:** `browser_fill_secret` supports
   `field: "login"` (username + password in one CDP call) and `include_totp: true`
   when a 2FA code input appears on the same form.
3. **Risk-tiered approvals:** Host-bound, read-only (`GET`/`HEAD`) `api_key` uses
   (`readOnly: true`) auto-allow when the item's approval is `per_conversation` or
   `allowed` on non-shared, interactive turns. Writes, logins, cards, `every_use`
   items, shared bots, and `command`/`window` sinks retain their existing approval
   gates.
4. **Hardened proxy custody:** `startEgressProxy` rejects any request carrying an
   unrecognized or revoked `ta_ph_*` placeholder with `403`, scrubs raw, base64,
   base64url, hex, URL-encoded, and JSON-escaped secret forms from upstream
   responses and headers, and pairs with `bindVaultSecretsToProxy` in
   `@tiny-agents/agent` (alongside hex scrubbing in `secretRedactor`).
5. **End-to-end HTTPS & SSH proxy custody:** `startEgressProxy` supports
   `tlsIntercept: true` with an in-process pure-Node X.509 v3 CA (`generateLocalCa`)
   for HTTPS `CONNECT` placeholder substitution, `startSshAgentProxy` provides a
   host-mediated read-only SSH signing socket (`SSH_AUTH_SOCK`) so private keys
   never enter the sandbox, and `codemode` supports `vault.ref(handle)`
   (`⟦vault:handle⟧`) exit substitution in `sandbox.fetch`.
6. **Consolidated `vault` tool:** `createVaultToolkit` exposes a single deferred
   `vault` tool (`search`, `bind`, `fill`, `request`, `capture`) alongside
   `vault_list` for backward compatibility.
7. **OS Keychain / Secret Service / DPAPI master-key cascade:** `applyGeneratedSecrets`
   resolves and persists `SECRETS_KEY` through `env → OS keychain (macOS Keychain,
   Linux Secret Service, Windows DPAPI) → 0600 secrets.json`, configurable via
   `SECRETS_DISABLE_OS_KEYCHAIN=1`.

## Consequences

- Common API and browser flows skip `vault_list` and collapse multi-step login
  fills into one tool call.
- Read-only API lookups through host-bound sinks no longer interrupt the owner,
  concentrating approval cards on mutations, logins, cards, and raw-secret sinks.
- Stale or forged placeholders fail closed at the egress boundary instead of
  leaking upstream, and hex-encoded secret echoes are scrubbed everywhere.
