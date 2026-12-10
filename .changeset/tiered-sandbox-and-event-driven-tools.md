---
"tiny-agents": minor
"@tiny-agents/agent": minor
"@tiny-agents/sandbox": minor
"@tiny-agents/sandbox-sdk": minor
---

Rebuild the sandbox toolkit around `exec` (session snapshots, `yield_ms` auto-backgrounding, middle-out truncation, benign/signal exit notes, untrusted output fencing), `process` (`from_offset` cursor reads, wait/list/kill), `read_file` (line-ranged), `edit_file`, atomic `write_file`, and QuickJS `codemode`, sharing read/edit helpers with `coding.ts`. Add a transport-neutral `SandboxRuntime` (`localRuntime` / `sshRuntime`), a local OS-isolated runtime (`bwrap` on Linux / Seatbelt on macOS) wired as the `local` sandbox place plugin, and a fail-closed host-side HTTP/CONNECT egress and credential proxy.
