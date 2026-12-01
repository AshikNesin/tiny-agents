---
"tiny-agents": patch
---

Three trust-boundary fixes around the Claude worker.

- The worker's bearer token is no longer a permanent file on the sandbox. The
  app mints a 32-byte secret per boot and pipes it to the worker's stdin over
  the SSH exec channel, and the worker reads it there, so coding sessions'
  Bash and bots' `run_command` (which run as the same sandbox user) can no
  longer `cat` it off the disk and open their own authenticated WebSocket to
  the control plane. Only a sha256 verifier of the token is kept on the
  sandbox, so re-ensuring with the same token does not restart the worker; a
  fresh app boot rotates the secret and restarts it.
- A pending coding approval can now be answered only by the worker connection
  that owns the session: the one that started it, or the one that took it over
  by resuming the session after that connection dropped. Before, any
  authenticated peer could answer any session's approval, so a gated agent
  that reached the token could approve itself through a second connection.
- Coding sessions no longer load `project` or `local` Claude Code settings:
  `settingSources` is `["user"]`. A worktree is checked out from repository
  content, third-party PR branches included, so its `.claude/settings.json`
  could previously auto-approve tools and run `hooks` commands on the sandbox
  without the approval gate, as soon as a session started there. A repo's
  `CLAUDE.md` no longer feeds a session automatically.
