# 0060: A small core, and features as plugins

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
- Built since: the modify points `message.received` (a plugin may rewrite or
  refuse a message), `context` (a plugin adds a system prompt section) and
  `model.before` (a plugin rewrites the messages a model call sends);
  listeners for every event in `Listeners` (`packages/plugin/src/index.ts`);
  lint R27, so only `plugins.ts` imports a plugin; and the features below
  moved onto plugins.
- **Channel socket.** `start` receives `channel` (`Channel` in the contract,
  `botChannel` in `apps/web/src/server/api/bots/bots.channel.ts`): `send`
  hands a message to a bot as its owner. With the `turn.ended` listener and
  `finishedReplyTo`, a plugin can bring any outside chat to a bot and carry
  its reply back. No channel plugin ships; the socket is the point.
- **Inference socket.** A plugin's `inference()` returns pi-ai providers. At
  boot `syncPluginModels` (`apps/web/src/server/api/models/models.config.ts`)
  writes each as a provider of kind `plugin` with its models, and the runtime
  registers the providers themselves. They go into the tables, not only into
  memory, because a bot's model and every model role are foreign keys to
  `models`. Settings shows them read-only. A provider whose plugin is gone
  stays, marked unreachable, so bots that use it say why.
- **Harness socket.** A plugin's `harnesses()` returns `HarnessPlugin`s
  (`packages/agent/src/engine.ts`). The runtime opens each with an
  `EngineHost` and knows no harness by name: it routes a conversation to the
  harness whose `runs` claims it, else to pi. A harness compiles its own part
  of a conversation (`compile`, carried as `CompiledConversation.engine`),
  reads its own trace entries (`traceRecord`) and tests its own models
  (`probe`). The catalog marks a model unavailable (`no_harness`) while no
  harness runs its engine. pi stays in the core: every conversation is a
  pi-durable conversation, and a harness falls back to pi.
- **The host holds no pi-durable types.** `EngineHost`
  (`packages/agent/src/harness-host.ts`) gives a harness three things:
  `store`, a journal of its own entries per conversation plus named state
  documents (`harnessState`), written in atomic `transact` calls; `tools`, the
  bot's tool surface, whose `run` goes through the same gate, hooks, approvals
  and secret redaction as a pi turn; and `turnEnded`, which drops what still
  waits on a finished turn. A harness asks the host to run a tool by name. It
  never holds a tool's code, so it cannot route around an approval. The cost
  is a small API to keep stable; the alternative, handing a harness the
  pi-durable `Harness` and `ToolGate`, made every harness a part of the core.
- **Claude Code is a third-party-style plugin.** Its harness is its own
  package, `packages/claude-code` (`@tiny-agents/claude-code`), that imports
  only `@tiny-agents/agent`'s root, the Claude worker, models and sandbox.
  Lint R11 holds it there, and holds `packages/agent` to importing neither it
  nor the Claude worker. `apps/web/src/server/api/claude-code/claude-code.plugin.ts`
  installs it and owns the plan's status and account routes. It loads only
  when `PLUGINS` names it (`plugins()` in `apps/web/src/server/plugins.ts`),
  so a new install runs without it. Opt-in is an environment list, not a
  Settings switch, because harnesses are fixed when the runtime opens:
  changing them needs a restart either way. Its data did not move: entries
  keep their `claude.*` kinds and its state document keeps the kind
  `tiny.claude-plan`, so conversations from before read the same.
- **The app's Claude features are behind the plugin too.** The Code page's
  Claude Code harness, Claude plan model discovery and the terminal's sign-in
  preset come from the plugin's surface (`codeHarness`, `listClaudePlan`,
  `terminalLines`), read through `plugins.ts`. With the plugin off, the Code
  page offers no Claude Code harness, discovery says the plugin is off, and
  the sign-in preset is refused. Lint R11 keeps every other app file from
  importing `@tiny-agents/claude-code` or the plugin's files. Each field has
  one user today; they are kept because a second coding harness or terminal
  preset fits them without a new field.
- **The client hides what a plugin that is off would offer.** `GET
  /api/v1/features` also lists the plugins this server runs (`plugins`, from
  `pluginIds()`), and the web client reads it (`usePluginOn`). With
  claude-code off, Settings → Models leaves the Claude plan kind out of
  Add models, and a saved Claude plan account shows why its models cannot run
  instead of its sign-in, fallback and max turns. The list rides on the
  features response, which every Settings page already loads, rather than a
  new endpoint: plugins, like features, say what this install has on. The
  model picker still lists Claude plan models as unavailable ("its plugin is
  off"), so a bot set to one shows why it stopped.
- **Gating, defaults and the turn lifecycle** moved off the core's hand
  lists in ADR 0062: a plugin declares the `feature` switch that gates its
  toolsets and the `defaults` bots select, and one `turnLifecycle()`
  (`apps/web/src/server/api/bots/bots.settled.ts`) emits every turn event,
  replacing the `app().pluginListeners` global.
- **The Claude plan's account rules** moved off the models feature's name
  checks in ADR 0069: the plugin declares its provider kind's rules
  (`providerKinds`, replacing `listClaudePlan`) and the core reads them.
- **Not built, on purpose: a database file per npm plugin.** No npm plugin
  exists yet. Build it with the first one that needs storage of its own.
