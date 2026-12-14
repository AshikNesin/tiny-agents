# 0069: A plugin declares its provider kind's rules

- Status: **superseded** by [0102](0102-remove-claude-and-amp.md), which removed the Claude
  subscription harness. Before that: accepted (amends [0060](0060-a-small-core-and-plugins.md))
- Date: 2026-12-06

## Context

ADR 0060 hid Claude Code from the runtime behind the harness socket, but the
models feature still knew the Claude plan by name. `models.service.ts`,
`models.endpoint.ts`, `models.discovery.ts`, `models.probe.ts` and
`code.plugin.ts` compared an account's kind with `"claude-plan"` to decide
five things: the account has no endpoint or key, there is at most one,
it keeps a fallback model and a turn limit, and Claude Code lists its models.
The listing reached the core through a surface field named for the plan,
`listClaudePlan`, and `discoverModels` (`packages/models/src/discovery.ts`)
called it. A second plugin with a kind like this one would have meant a second
set of name checks.

## Decision

- **The plugin declares the rules.** `ProviderKindRules`
  (`packages/models/src/discovery.ts`) holds `connectionless`,
  `singleAccount`, `fallback`, `maxTurns` and `listModels`. A plugin lists
  them in its surface's `providerKinds` (`PluginSurface` in
  `apps/web/src/server/plugins.ts`), which replaces `listClaudePlan`. The
  claude-code plugin declares `claude-plan` with all five.
- **The models feature reads them, never the name.** `kindRules` and
  `kindOwner` (`apps/web/src/server/api/models/models.endpoint.ts`) look a
  kind up in `pluginProviderKinds`. Whether a fallback may run is a question
  of engine, so it reads `PROVIDER_KINDS[kind].engine` (`runsOnPi`), and the
  code toolkit counts any enabled account a harness runs. Deleting a model
  moves every account's saved `fallbackModelId`, read from the saved
  settings.
- **Rules come from every plugin the build has, running or not.**
  `pluginProviderKinds` reads the built-in and opt-in plugins and marks each
  owner `on` if `plugins()` runs it. The rules describe a saved account, which
  stays when its plugin is off, so a Claude plan account can still be renamed
  and keeps its fallback with claude-code off, as before. Only `listModels`
  needs the plugin running; with it off, refreshing an account names the
  plugin to turn on, and discovering for a new account finds no models.
- **Claude Code's listing moved into its package.** `discoverClaudePlan`
  (`packages/claude-code/src/models.ts`) turns what Claude Code lists into
  models and its errors into `DiscoveryError`s. `discoverModels` no longer
  knows the kind.

## What stays, and why

- **Stored strings.** Accounts keep the kind `claude-plan`, traces keep the
  harness tag `claude-plan` (`TraceHarness` in `packages/agent/src/trace.ts`),
  and the API keeps `claude-plan` in `models.schema.ts` and
  `claudePlanFallback` in its in-use error. Old rows and old traces read the
  same, and the client needs no change.
- **What the core knows about the kind as data.** `PROVIDER_KINDS` keeps its
  label, engine and size defaults, and `resolveCapabilities` keeps naming
  Claude model ids from pi-ai's catalog. Moving these would make the kind an
  open string across the models package, its types and the wire schema, for
  a second plan kind that does not exist yet.
- **The catalog's `claudePlan()`** and its note stay in
  `packages/models/src/model-catalog.ts`: the claude-code package reads them,
  so they are the plugin's API, not a core branch.
- **The Settings client** still shows the plan's sign-in, fallback and max
  turns by kind. Moving them needs client slots for plugins, a larger change
  than this one.

## Alternatives that lost

- **Rules only from running plugins.** With claude-code off, a saved plan
  account would lose its rules: renaming would still work, but its fallback
  would be refused and creating one would ask for a key. The old behaviour
  and its tests would change for no gain.
- **A new socket in the plugin contract** (`packages/plugin`). No npm plugin
  declares a kind yet; the surface already carried the Claude field. Move the
  field to the contract with the first npm plugin that needs it.
- **Opening `ProviderKind` to any string** so a plugin can add a kind the
  core has never seen. That is the full version of this ADR, and costs a
  schema, type and client change; the rules here are the part that had
  behaviour.

## Consequences

- A plugin declares rules for a provider kind the core already lists and
  gets keyless, single-account, fallback, max-turn and listing behaviour
  without a core edit. `tests/server/routes/models.routes.test.ts` checks this with a test
  plugin that declares the rules for `gemini`.
- Errors take the kind's label: "The Claude plan account takes no key.",
  "This account has no fallback.", "This account has no max turns."
- The core still names `claude-plan` in `resolveCapabilities`, the catalog's
  `claudePlan()` and its note, `PROVIDER_KINDS`, `PROVIDER_TEMPLATES` and the
  stored-string types above.
