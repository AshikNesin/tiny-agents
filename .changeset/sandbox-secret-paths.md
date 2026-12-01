---
"@tiny-agents/sandbox": patch
"tiny-agents": patch
---

Two sandbox secret paths no longer cross state the agent can rewrite.

- A desktop tool exec no longer sources the agent-writable `$PROFILE/.desktop-env`. It takes the X display from the launch report, sets a root-owned `PATH`, and calls `xdotool`, `wmctrl`, `scrot`, `xclip`, `gtk-launch` and `gio` by their absolute `/usr/bin` paths, so a `run_command`-planted shim in the profile's `bin` or a rewritten `.desktop-env` can no longer capture what `computer_fill_secret` types (or fake the window binding it checks). The stack's ready check now verifies those absolute paths.
- The vault token the app hands to `git push` no longer travels through the command's environment, and its credential helper answers `github.com` over `https` only. The token is read onto a file descriptor the helper opens after matching the host, so a project's own `url.<attacker>.insteadOf` or a rewritten `remote.origin.url` gets no credential at all, and `/proc/<pid>/environ` of the git process never contains it.
