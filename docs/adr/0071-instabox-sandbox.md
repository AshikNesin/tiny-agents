# ADR 0071: The sandbox can run on Instabox

- Status: **accepted** (builds on [0054](0054-a-sandbox-machine-below-the-connection.md))
- Date: 2026-12-07
- Issue: #729

## Context

People want to bring their own cloud box as the bots' browser and terminal,
without running a VM of their own or setting up AWS. Instabox gives a
Debian machine per API key, with REST to create and wake it and an SSH gateway
that supports PTYs, exec, SFTP subsystems and local port forwarding. A spike
against the real API (issue #729) found: `POST /wake` answers a running machine
in about 66 ms, exec over HTTPS takes about 1.7 s per call, the login user is
`user` with passwordless `sudo`, and the agent-browser template already has
Xtigervnc and Chromium.

## Decision

- Choosing Instabox in Settings → Features → Sandbox builds an `instaboxMachine`
  (`packages/sandbox/src/instabox/machine.ts`, the `@tiny-agents/sandbox/instabox`
  subpath). It is a `SandboxMachine` as ADR 0054 defines one. Nothing above the
  machine changes: the browser, live view, terminal, computer and attachments
  run over the same connection.
- `ready()` calls `/wake`. On a 404 it finds the machine by name or creates
  it. On a 409 (paused or stopped by hand) it reads the state and calls
  `/start`.
- `dial()` mints an SSH token and returns it as the user name, with no key. It
  pins the host key to the token's `hostKeyFingerprint`, not trust on first
  use.
- The REST client (`packages/sandbox/src/instabox/api.ts`) is a port. Tests
  pass a fake for it and run the real connection against the in-process SSH
  server.
- The settings are options the owner sets in Settings, not env vars:
  `sandboxProvider` (`ssh` or `instabox`; the `SANDBOX_PROVIDER` env var still
  sets it, for `microvm`), `sandboxInstaboxApiKey` (sealed like
  `sandboxSshKey`), `sandboxInstaboxMachine` and `sandboxInstaboxTemplate`.
  Their names start with `sandbox`, so saving one closes the connection and
  restarts the tools, as a new host does.

## Consequences

- No SSH key or host is configured, and the API key never enters the machine.
- The app must reach `ssh.instabox.sh:2222` over TCP.
- A token per dial means a few tokens per hour of use, each valid for 7
  days. Caching one would need the connection to tell the machine when a
  login is refused, which `SandboxMachine` has no way to do.
- VS Code over SSH is not offered for Instabox yet.

## Alternatives considered

- **Env vars, as for the MicroVM.** The app had just shed many env vars, and
  an API key the owner pastes belongs with the other sealed keys in Settings.

- **Instabox's HTTPS APIs instead of SSH** (exec, files, a terminal WebSocket,
  VNC over WebSocket, private port URLs). They work where TCP 2222 is blocked,
  but they would be a second connection implementation, and exec costs about
  1.7 s a call. Keep them for a host that blocks 2222.
- **SSH certificates** (`POST /connections`). They need a key pair and ssh2's
  limited certificate support. The token logs in with `none`, which ssh2
  tries first.
- **The provider's own browser.** Instabox has no CDP URL, and launching our
  own Chrome keeps the egress proxy (ADR 0038) and takeover.
