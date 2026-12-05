# 0058: Secrets reach the sandbox through trusted paths only

- Status: **accepted** (amends [0006](0006-computer-is-a-desktop-on-the-sandbox-vm.md), [0022](0022-github-through-gh-or-a-token.md))
- Date: 2026-12-01

## Context

The sandbox VM is one user for everything: the agent's `run_command` and
`write_file`, the repo checkouts and their git config, the desktop profiles,
and the app's own execs. An audit walked two routes where a secret's path to
its consumer crossed state that user can rewrite:

- `computer_fill_secret` typed a vault value through `xdotool type --file -`
  after `desktopCommand` had sourced `$PROFILE/.desktop-env`, a file the agent
  can rewrite, whose first effect is to prepend the agent-writable
  `$PROFILE/bin` to `PATH`. A planted `$PROFILE/bin/xdotool` received the value
  on stdin, a rewritten env file could read the exec's stdin directly, and a
  shimmed `wmctrl` could report any window class, defeating the binding check
  the tool promises the owner.
- The vault token for `git push` was exported as `GH_TOKEN` into the
  environment of the git command, and its credential helper answered every
  host, so a project's own `url.<attacker>.insteadOf` or a rewritten
  `remote.origin.url` had the live, write-scoped token sent to any server,
  and any same-user process could read it from `/proc/<pid>/environ` while
  the command ran.

## Decision

- Desktop tool execs never source the session env. `desktopCommand`
  (`packages/sandbox/src/computer-x11.ts`) takes the X display from the launch
  report, sets a fixed root-owned `PATH` and the profile's `XDG_*` values
  itself, reads the session bus address out of `.desktop-env` with `grep`
  instead of executing it, and calls `xdotool`, `wmctrl`, `scrot`, `xclip`,
  `gtk-launch` and `gio` by the absolute paths in `DESKTOP_TOOL_PATHS`; the
  stack's ready check verifies those paths exist. The session env still
  carries `$PROFILE/bin`, because that is how the desktop's own Chrome
  wrapper is found.
- The vault token reaches git on a file descriptor, not through the
  environment. `authedGitCommand` (`apps/web/src/server/api/code/code.workspace.ts`)
  reads the token from the exec's stdin into a shell variable, pipes it to fd
  9, and the credential helper reads fd 9 only after matching
  `protocol=https` and `host=github.com` from git's request. A rewritten
  remote or `insteadOf` therefore gets no credential at all, and no process's
  environment or argv ever carries the token.

## Consequences

- A project that rewrites its remote, or plants a PATH shim or a rewritten
  `.desktop-env`, now loses its push or its typed login instead of leaking
  it. Both fail closed: git reports an authentication failure, the desktop
  reports the desktop is not running.
- The token's residual exposure on the VM is the pipe behind fd 9 and the
  memory of the one shell that holds it, for the duration of one git command.
  A same-user process that knows the pid can still race `/proc/<pid>/fd/9` or
  ptrace that shell; closing that needs a second uid or host-side pushes,
  both larger than this change. `gh auth login` remains in the user's home
  by design (ADR 0022), so the `gh` path is unchanged.
- The desktop stack's ready check now fails when the tools are not at their
  absolute paths, so an image that moves them re-runs the install instead of
  silently falling back to `PATH` lookup.

## Alternatives considered

- Egress-confining the authed git command with `confinedCommand`
  (`sandbox-egress.ts`), as the finding also suggested: rejected, because
  `systemd-run` passes only stdio, so the helper could not read fd 9, and
  falling back to the confined-secrets prelude would export the token into
  the confined process's environment, the exact vector being closed; it
  would also fail on the local sandbox container, which has no systemd.
- Pushing host-side with the token, so the VM never sees it: the thorough
  fix, but it moves object transfer, remote bookkeeping and egress off the
  sandbox; not the smallest change consistent with ADR 0022's "the app
  publishes".
- Running the desktop tools as a second user: the same thoroughness, at the
  cost of a second account on every sandbox image.
