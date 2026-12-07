# ADR 0071: Where the sandbox runs is a plugin, and Instabox is one

- Status: **accepted** (builds on [0054](0054-a-sandbox-machine-below-the-connection.md), amends [0060](0060-a-small-core-and-plugins.md))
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

The core knew each place the sandbox could run by name. The sandbox host
branched on `ssh` and `microvm`, the core's options held the VM's host, user,
port and key, and the Settings card drew the VM's fields. A first Instabox
version added a third branch, four options and its own Settings fields to the
same files. Every later provider (Upsy, E2B) would have done the same, which is
the wiring by name that ADR 0060 removed for features.

## Decision

- **A place is a plugin's surface field.** `sandboxPlace` (`SandboxPlace` in
  `apps/web/src/server/api/sandbox/sandbox-place.ts`) gives an `id`, a `label`,
  an optional `note`, whether Settings offers it (`inSettings`), its
  `options`, `target()`, which returns the `SandboxMachine` (ADR 0054) and a
  key that changes when its settings change, and `configured()`. A place may
  also give `publicKey()`, `editor()` (the VS Code SSH target) and `prepare()`,
  which runs at boot. `pluginSandboxPlaces` (`apps/web/src/server/plugins.ts`)
  lists them and refuses two places with one id.
- **The core asks the chosen place and knows no place by name.**
  `sandbox-host.ts` reads `sandboxProvider` (default `ssh`) and asks that
  place for the machine. It keeps what every place shares: one connection per
  target, the host-key store, and closing them all. A place that no plugin
  offers fails on first use with its name, as a misconfigured MicroVM does.
- **A place declares its own settings.** Each entry in `options` is an
  `OptionDef` with a `label`, `hint` and `placeholder`. They are stored as the
  core's options are, through `readSetting` and `saveSetting`
  (`apps/web/src/server/api/options/options.ts`): the same `kv` rows, the same
  sealing for a `secret` one, the same env override and refusal messages.
  `sandbox-settings.ts` (`apps/web/src/server/api/sandbox/`) lists them with
  `sandboxProvider`, refuses a key that the core or another place already has,
  and serves them to the options routes and to reseal. The list sends each
  with its `field`, and the Settings card draws the chosen place's fields and
  its note without knowing them. Saving one closes the sandbox connection, as
  saving `sandboxProvider` does.
- **Three plugins offer the three places.** `vm-sandbox` (`ssh`: your VM over
  SSH, with the app's key, its public half and the VS Code target),
  `microvm-sandbox` (`microvm`: set by env, so `inSettings` is false) and
  `instabox-sandbox` (`instabox`). The VM keeps its option names
  (`sandboxHost`, `sandboxSshKey` and the rest), so saved settings and their
  seals read the same.
- **Instabox's library is its own package**, `packages/instabox`
  (`@tiny-agents/instabox`), as `packages/claude-code` is for Claude Code. It
  imports `@tiny-agents/sandbox`'s root only. `ready()` wakes the machine,
  waits while it is busy, starts it when it is stopped or paused, and finds or
  creates it by name when it is gone. `dial()` mints an SSH token and returns
  it as the user name, with no key, and pins the host key to the token's
  `hostKeyFingerprint`, not trust on first use. Every request has a timeout,
  and waiting for an operation or a busy machine has a deadline.
- **Lint R11 holds the line.** In `apps/web`, only `microvm-sandbox/` and
  `instabox-sandbox/` import their libraries, and nothing imports those
  folders but `plugins.ts`.

## Why these shapes

- **The seam is `SandboxMachine`.** A provider differs only in how a machine
  is found, woken and dialled; the shell, files, browser, live view, desktop
  and terminal all run over the one connection (ADR 0013). A place returns a
  machine, so a provider needs nothing above it.
- **Settings fields as data, not a client slot per plugin.** A plugin that
  ships its own routes and page repeats storage, sealing and the form for
  every provider, and the client still needs a slot to show it. A field list
  is the smallest slot: the core stores and draws, the plugin says what the
  fields mean. ADR 0069 left client slots for later; this is the first one.
- **In the app's surface, not the contract.** Like `providerKinds` and
  `attach`, a place names app types (`AppEnv`, the editor target). Move it to
  `packages/plugin` with the first npm plugin that offers a place.
- **`sandboxProvider` belongs to the sandbox feature**, in
  `sandbox-settings.ts`, not to the core's option list: its values come from
  the places.
- **`options.ts` does not import the plugin list.** Nearly every module reaches
  the options store, and the test setup loads it before a test's mocks. If it
  imported `plugins.ts`, every plugin module would load first and those mocks
  would not apply. Only `sandbox-settings.ts`, which the routes, the sandbox
  host and the reseal script import, reads the places.

## What stays, and why

- **The env vars.** `SANDBOX_HOST`, `SANDBOX_SSH_KEY_FILE`, `SANDBOX_PROVIDER`
  and the `SANDBOX_MICROVM_*` names stay in `apps/web/src/server/env.ts`. A
  place's option names its env var by that type, so a typo fails the build.
- **The MicroVM's library** stays at `@tiny-agents/sandbox/microvm`. Only its
  plugin imports it now; moving the package is separate.
- **The first-boot seed** in `features.ts` still saves the old default host for
  a server from before Settings had one.
- **`oidc.ts`** still reads `SANDBOX_PROVIDER=microvm` from the env, because
  the OIDC routes exist only for it.

## Consequences

- A new provider is a package, a place file and a plugin registered in
  `plugins.ts`; no core file changes.
  `tests/server/app/agent/sandbox-host.test.ts` checks the core with places it
  has never seen.
- The MicroVM's user now comes only from `SANDBOX_USER`. Before, a user saved
  in Settings for the VM also applied to it, though Settings never offered it
  there.
- Instabox: no SSH key or host is configured, the API key never enters the
  machine, and the app must reach ssh.instabox.sh on TCP port 2222. A token
  per dial means a few tokens per hour of use, each valid for 7 days. VS Code
  over SSH is not offered for Instabox yet.
- Saving an Instabox key checks only its `ibk_` prefix. A wrong key fails on
  the first command, with Instabox's answer.

## Alternatives considered

- **A branch per provider in the core**, as first built. It works for one, and
  every later provider edits the same five core files.
- **Env vars, as for the MicroVM.** The app had just shed many env vars, and
  an API key the owner pastes belongs with the other sealed keys in Settings.
- **A `sandboxMachine()` surface field with the settings left in the core.** It
  removes the branch, but the settings, most of what a provider adds, stay in
  the core.
- **Instabox's HTTPS APIs instead of SSH** (exec, files, a terminal WebSocket,
  VNC over WebSocket, private port URLs). They work where TCP 2222 is blocked,
  but they would be a second connection implementation, and exec costs about
  1.7 s a call. Keep them for a host that blocks 2222.
- **SSH certificates** (`POST /connections`). They need a key pair and ssh2's
  limited certificate support. The token logs in with `none`, which ssh2
  tries first.
- **The provider's own browser.** Instabox has no CDP URL, and launching our
  own Chrome keeps the egress proxy (ADR 0038) and takeover.
