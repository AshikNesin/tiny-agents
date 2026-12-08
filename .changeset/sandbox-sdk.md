---
"tiny-agents": minor
---

A small sandbox SDK, `@tiny-agents/sandbox-sdk` (`packages/sandbox-sdk`), drives a sandbox from any project: `createSandbox(machine)` or `sandbox(connection)`, then `run` (a failed or timed-out command is a result, not an error), the `$` template that quotes its values, and `files` (read, write into new folders, edit, list, stat, exists, mkdir, remove). Relative paths start at the login user's home, or at `workdir` when given. One `SandboxError` carries a `code` and a `retryable` flag. No app file uses it yet; see `docs/guides/sandbox-sdk.md` and issue #732.
