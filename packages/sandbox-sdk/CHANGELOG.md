# @tiny-agents/sandbox-sdk

## 0.3.1

### Patch Changes

- [#1002](https://github.com/AshikNesin/tiny-agents/pull/1002) [`6ea5dee`](https://github.com/AshikNesin/tiny-agents/commit/6ea5dee567cf7893ca24c97c753744f82d4ab451) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A schema that reads stored or received data must now equal the type it is for, or the code does not compile: `schemaFor<T>()` in `@tiny-agents/std` replaces the `z.ZodType<T>` annotation. This found one dropped field: the record of a planned vault use now keeps whether the request only reads. `parseJson`, `parseEach` and the other readers take the schema's type instead of the value's, so an owner plugin that calls `parseJson<Foo>(...)` drops the type argument.

## 0.3.0

### Minor Changes

- [#888](https://github.com/AshikNesin/tiny-agents/pull/888) [`a6f5c22`](https://github.com/AshikNesin/tiny-agents/commit/a6f5c22857bcdad22efea88c6a27be93fa3daf4d) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Remove the vault egress and SSH-agent proxy, which the app never wired in. `@tiny-agents/sandbox-sdk` drops `./proxy`, `startEgressProxy`, `startSshAgentProxy`, `generateLocalCa` and their types, and the local runtime's `egressProxyUrl` option; `@tiny-agents/sandbox` drops the same re-exports. `@tiny-agents/agent` drops `bindVaultSecretsToProxy` and its types, the `proxy` option of `createVaultToolkit`, the `egressProxy` and `sshAgentProxy` options of `createSandboxToolkit`, and `vault(action: "bind")`, which always failed. `exec` still passes secrets over stdin into a confined `systemd-run` with an egress allowlist.

## 0.2.0

### Minor Changes

- [#769](https://github.com/AshikNesin/tiny-agents/pull/769) [`ad5f8a7`](https://github.com/AshikNesin/tiny-agents/commit/ad5f8a7fd8e9db66b1df9d56a964343f20b2a721) Thanks [@usehoplite](https://github.com/apps/usehoplite)! - Rebuild the sandbox toolkit around `exec` (session snapshots, `yield_ms` auto-backgrounding, middle-out truncation, benign/signal exit notes, untrusted output fencing), `process` (`from_offset` cursor reads, wait/list/kill), `read_file` (line-ranged), `edit_file`, atomic `write_file`, and QuickJS `codemode`, sharing read/edit helpers with `coding.ts`. Add a transport-neutral `SandboxRuntime` (`localRuntime` / `sshRuntime`), a local OS-isolated runtime (`bwrap` on Linux / Seatbelt on macOS) wired as the `local` sandbox place plugin, and a fail-closed host-side HTTP/CONNECT egress and credential proxy.

- [#773](https://github.com/AshikNesin/tiny-agents/pull/773) [`5acfd96`](https://github.com/AshikNesin/tiny-agents/commit/5acfd963a59cefb2e239a7fddb711a213ef8fafc) Thanks [@usehoplite](https://github.com/apps/usehoplite)! - Add Vault v2 improvements (ADR 0079): an ambient `vault_manifest` prompt section with searchable `vault_list`, atomic `field: "login"` (+ optional `include_totp`) browser autofill, risk-tiered auto-allow for host-bound read-only (`GET`/`HEAD`) `api_key` requests, `bindVaultSecretsToProxy` for zero-custody proxy binding, fail-closed rejection of unrecognized `ta_ph_*` placeholders, and multi-encoding (including hex) secret redaction across both the egress proxy and `secretRedactor`.

- [#776](https://github.com/AshikNesin/tiny-agents/pull/776) [`abb77e4`](https://github.com/AshikNesin/tiny-agents/commit/abb77e46a9b6e7a1685f4f7d7097ab97c548aeec) Thanks [@usehoplite](https://github.com/apps/usehoplite)! - Complete Vault v2 proxy custody, tool consolidation, and master-key storage (ADR 0079):
  
  - Add pure-Node X.509 local CA (`generateLocalCa`) and `tlsIntercept: true` HTTPS `CONNECT` credential substitution to `startEgressProxy`, plus host-mediated read-only SSH signing via `startSshAgentProxy` (`SSH_AUTH_SOCK`).
  - Wire TLS CA trust and `SSH_AUTH_SOCK` into `sandbox` `exec`, and add `vault.ref(handle)` (`⟦vault:handle⟧`) exit substitution to `codemode` `sandbox.fetch`.
  - Add the consolidated deferred `vault` tool (`search`, `bind`, `fill`, `request`, `capture`) to `createVaultToolkit`.
  - Add the OS Keychain (macOS) / Secret Service (Linux) / DPAPI (Windows) master-key storage cascade for `SECRETS_KEY` with automatic fallback to `0600` `secrets.json` (`SECRETS_DISABLE_OS_KEYCHAIN=1` to opt out).
