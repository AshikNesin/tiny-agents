# ADR 0071: Where the sandbox runs is a plugin

- Status: **accepted** (builds on [0054](0054-a-sandbox-machine-below-the-connection.md), amends [0060](0060-a-small-core-and-plugins.md); amended by [0072](0072-provider-machines-live-in-the-sandbox-sdk.md), [0122](0122-a-plugin-gives-to-slots.md))
- Date: 2026-12-07
- Issue: #729

## Context

People want to bring their own cloud box (Instabox, Upsy, E2B) as the bots'
browser and terminal. The core knew each place the sandbox could run by name:
the sandbox host branched on `ssh` and `microvm`, the core's options held the
VM's host, user, port and key, and the Settings card drew the VM's fields. A
first Instabox version added a third branch, four options and its own Settings
fields to the same files, and every later provider would have done the same.
That is the wiring by name that ADR 0060 removed for features.

The goal is that a provider is a package you install and then choose in
Settings, with no core code written for it.

## Decision

- **The contract is in `@tiny-agents/sandbox`.** `SandboxPlace`
  (`packages/sandbox/src/place.ts`) gives an `id`, a `label`, an optional
  `note`, whether Settings offers it (`inSettings`), its `options` (each a
  `PlaceField`: `label`, `hint`, `placeholder`, `secret`, `problem`),
  `target()`, which returns the `SandboxMachine` (ADR 0054) and a key that
  changes when its settings change, and `setupHint()`, which says what is left
  to set up, or nothing once it is configured. A place may also give
  `publicKey()`, `editor()` (the VS Code SSH target) and `prepare()`, which
  runs at boot. A plugin offers one in its surface's `sandboxPlace`, and
  `pluginSandboxPlaces` (`apps/web/src/server/plugins.ts`) lists them and
  refuses two with one id.
- **A place reads its settings through `setting(key)`**, which `target()`
  receives. The core stores them, so a provider package needs no app import:
  it depends on `@tiny-agents/sandbox` and `@tiny-agents/plugin` and exports
  its plugin.
- **The core asks the chosen place for everything it does.** It names one
  place only as the default, `ssh`.
  `sandbox-host.ts` reads `sandboxProvider` (default `ssh`) and asks that
  place for the machine. It keeps what every place shares: one connection per
  target, the host-key store, and closing them all. A place that no plugin
  offers fails on first use with its name.
- **The core stores and draws a place's settings.** They use the core's
  option store through `readSetting` and `saveSetting`
  (`apps/web/src/server/api/options/options.ts`): the same `kv` rows, the
  same sealing for a `secret` one, the same env override and refusal
  messages. `place-settings.ts` (in `options/`) lists them with `sandboxProvider`, refuses a
  key that the core or another place already has, and serves them to the
  options routes and to reseal. The Settings card draws the chosen place's
  fields and note without knowing them. Saving one closes the sandbox
  connection.
- **The two places that exist are plugins.** `vm-sandbox` (`ssh`: your VM
  over SSH, with the app's key, its public half and the VS Code target) and
  `microvm-sandbox` (`microvm`: set by env, so `inSettings` is false). The VM
  keeps its option names (`sandboxHost`, `sandboxSshKey` and the rest), so
  saved settings and their seals read the same.
- **Lint R11 holds the line.** In `apps/web`, only a `*-sandbox/` plugin
  folder imports its library, and nothing imports those folders but
  `plugins.ts`.

## Why these shapes

- **The seam is `SandboxMachine`.** A provider differs only in how a machine
  is found, woken and dialled; the shell, files, browser, live view, desktop
  and terminal all run over the one connection (ADR 0013). A place returns a
  machine, so a provider needs nothing above it.
- **Settings fields as data, not a client slot per plugin.** A plugin that
  ships its own routes and page repeats storage, sealing and the form for
  every provider, and the client still needs a slot to show it. A field list
  is the smallest slot: the core stores and draws, the plugin says what the
  fields mean.
- **In `@tiny-agents/sandbox`, not `@tiny-agents/plugin`.** A place is made
  of the sandbox's types (`SandboxMachine`, `HostKeyStore`), and every
  provider already depends on that package. The plugin contract stays free of
  them. The app narrows `env` to `AppEnv` (`AppSandboxPlace` in
  `apps/web/src/server/api/sandbox/sandbox-place.ts`), so the built-in places
  keep reading env vars by checked name.
- **`setting()`, not `env`, for a package.** A package cannot import the
  app's option store, and handing it `AppEnv` would tie it to the app's types.
  The built-in places still take `env` for the env vars only they have.
- **Installing is a dependency and one line in `plugins.ts`.** ADR 0060
  compiles plugins in and loads nothing at runtime; that stays.

## What stays, and why

- **The env vars.** `SANDBOX_HOST`, `SANDBOX_SSH_KEY_FILE`, `SANDBOX_PROVIDER`
  and the `SANDBOX_MICROVM_*` names stay in `apps/web/src/server/env.ts`.
- **The MicroVM's library** stays at `@tiny-agents/sandbox/microvm`. Only its
  plugin imports it now; moving the package is separate.
- **The first-boot seed** in `features.ts` still saves the old default host for
  a server from before Settings had one.
- **`oidc.ts`** still reads `SANDBOX_PROVIDER=microvm` from the env, because
  the OIDC routes exist only for it.

## Consequences

- A new provider is a package that exports a plugin, added as a dependency and
  listed in `plugins.ts`; that line is the only core change, and no core
  code is written for the provider.
  `tests/server/app/agent/sandbox-host.test.ts` checks the core with a place
  it has never seen.
- The MicroVM's user now comes only from `SANDBOX_USER`. Before, a user saved
  in Settings for the VM also applied to it, though Settings never offered it
  there.

## Alternatives considered

- **A branch per provider in the core**, as first built. It works for one, and
  every later provider edits the same core files.
- **Env vars per provider, as for the MicroVM.** The app had just shed many
  env vars, and an API key the owner pastes belongs with the other sealed keys
  in Settings.
- **A `sandboxMachine()` surface field with the settings left in the core.** It
  removes the branch, but the settings, most of what a provider adds, stay in
  the core.
- **Loading provider packages at runtime.** Install without a code line, but
  it reverses ADR 0060's compiled-in list and its type check against the core.
