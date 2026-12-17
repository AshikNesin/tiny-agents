---
"@tiny-agents/sandbox-sdk": minor
"@tiny-agents/sandbox": minor
"@tiny-agents/agent": minor
---

Remove the vault egress and SSH-agent proxy, which the app never wired in. `@tiny-agents/sandbox-sdk` drops `./proxy`, `startEgressProxy`, `startSshAgentProxy`, `generateLocalCa` and their types, and the local runtime's `egressProxyUrl` option; `@tiny-agents/sandbox` drops the same re-exports. `@tiny-agents/agent` drops `bindVaultSecretsToProxy` and its types, the `proxy` option of `createVaultToolkit`, the `egressProxy` and `sshAgentProxy` options of `createSandboxToolkit`, and `vault(action: "bind")`, which always failed. `exec` still passes secrets over stdin into a confined `systemd-run` with an egress allowlist.
