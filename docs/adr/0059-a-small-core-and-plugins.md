# 0059: A small core, and features as plugins

- Status: **accepted**
- Date: 2026-12-06

## Context

Every feature was wired into the core by name, in four places: its routes and
jobs in `FEATURES` (`apps/web/src/server/api/features.ts`), its tools in
`allBuiltinCapabilities` (`apps/web/src/server/api/bots/bots.runtime.ts`), its
work after a turn in `startSettledPipeline`
(`apps/web/src/server/api/bots/bots.settled.ts`), and its boot steps in
`entry.node.ts`. Adding or removing a feature meant editing all four, and
nothing let a feature watch or change a tool call without the gate knowing it
by name.

The goal is a core that holds only what every feature relies on, and features
that plug into it through a short, fixed list of sockets, the way pi's
extensions do. Later, a plugin should be installable from npm.

## Decision

- **The contract is `@tiny-agents/plugin` (`packages/plugin`).** A plugin is
  one object from `definePlugin`: an `id`, and any of `toolsets`, `tools`
  (tool hooks), `surface` (routes, jobs) and `start`. `checkPlugins` refuses a
  duplicate id, a malformed id, or a plugin built for another contract number
  (`PLUGIN_CONTRACT`). The package imports only types from
  `@tiny-agents/agent`, so an npm plugin can depend on it.
- **The host fills in two types.** `Plugin<Host, Surface>` is generic: the app
  sets `Host` (the runtime and the side caller) and `Surface` (a `Feature`
  without its name) in `apps/web/src/server/plugins.ts`, so the contract
  package needs neither Hono nor the app.
- **One list.** `plugins()` in `apps/web/src/server/plugins.ts` returns the
  checked list. `createWebApp` mounts each surface's routes and
  `registerJobHandlers` registers its jobs; the runtime installs each
  plugin's toolsets and tool hooks; the boot step "plugins" calls each
  `start`, and the settled pipeline runs the `turn.ended` listeners it
  returns. It is a function, not a constant, because a plugin's module
  imports parts of the core that import the list back.
- **Tool hooks run inside the gate, for every harness.** `ToolGate.run`
  (`packages/agent/src/gate.ts`) calls each plugin's `before` after the budget
  and run-cap checks and before the tool's own plan, and each `after` on the
  scrubbed result (`packages/agent/src/tool-hooks.ts`). A `before` may change
  the arguments, raise the call to Ask, or deny it; it cannot lower a call to
  Allow, because the gate's own decision still runs and an Ask only adds to
  it. Its answer is memoized with the step, so a replay after a restart
  reuses it. A `before` that throws or takes over ten seconds denies the call;
  an `after` that fails is skipped and reported.
- **Plugins are compiled in.** The list is code, type-checked against the
  core. There is no runtime loading. An npm plugin is a dependency imported in
  `plugins.ts`.
- **Memory is the first plugin** (`apps/web/src/server/api/memories/memories.plugin.ts`):
  its toolset, routes, weekly tidy job, tidy scheduling and capture after a
  turn all moved from the core's lists into its plugin object.

## Consequences

- A plugin's files stay in its feature folder for now. Moving plugins to
  their own top-level folders would also move their client pages and wire
  types, which R13, R26 and `tests/server/checks/feature-shape.test.ts`
  place by path; that move is separate from proving the contract. The
  feature-shape check accepts routes mounted by `<feature>.plugin.ts`.
- The memory capture listener reads the conversation's owner itself, one
  more lookup per finished turn, because the contract's `turn.ended` carries
  only the conversation id, its start time and its chat.
- A plugin runs in-process with the core's access. The gate's hooks apply to
  tool calls, not to what a plugin's own code does. Code that has not been
  read still belongs behind MCP.
- Not built yet: the other modify points (`message.received`, `turn.start`,
  `model.before`, `reply.before`), listeners for events other than
  `turn.ended`, channel, inference and harness sockets, and a separate
  database file for npm plugins.
