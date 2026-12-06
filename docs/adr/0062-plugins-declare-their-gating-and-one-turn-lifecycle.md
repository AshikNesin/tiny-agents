# 0062: Plugins declare their feature switch and defaults; one turn lifecycle

- Status: **accepted** (amends [0060](0060-a-small-core-and-plugins.md))
- Date: 2026-12-06

## Context

ADR 0060 made `plugins()` (`apps/web/src/server/plugins.ts`) the one list of
features, but two things still lived outside it.

1. **The core named plugin toolsets by hand.** `bots.runtime.ts` mapped
   toolset ids to feature switches and kept a list of ids to reinstall when a
   setting changes; `bot-toolkits.ts` listed which ids a bot and a project bot
   select; `entry.node.ts` closed browser and computer sessions and attached
   their VNC sockets. Adding, removing or renaming a plugin's toolset meant
   editing these lists, and nothing failed when one was missed.
2. **Two modules each watched a turn.** `plugins.ts` subscribed to the
   runtime's activity to emit `turn.started`, and `bots.settled.ts` subscribed
   again, with its own map of start times, to run the settled steps and
   `turn.ended`. The listeners for `message.received` and `tool.finished`
   reached the runtime's hooks through a global, `app().pluginListeners`,
   while `entry.node.ts` handed the same listeners to the settled pipeline by
   hand.

## Decision

- **A plugin declares its gate and its defaults** (`PluginParts` in
  `packages/plugin/src/index.ts`): `feature`, the switch that must be on for
  its toolsets to install and its defaults to be selected, and `defaults`, the
  toolset ids a bot (`bots`) and a project bot (`projectBots`) select. The app sets the switch type to
  `FeatureName`, so a misspelt switch fails the typecheck. The fields are
  optional, so the contract number stays 1.
- **The core builds its lists from `plugins()`.** `pluginToolsets` leaves out
  a plugin whose switch is off; `reinstallPluginToolsets` reinstalls every
  plugin's toolsets when a setting changes, and leaves out those switched
  off; `botToolkits` and `missingToolkits` read `pluginDefaultToolsets`, which
  leaves out the defaults of a plugin whose switch is off. Only the core's own
  toolsets stay core lists (`CORE_BOT_TOOLKITS` and
  `CORE_PROJECT_BOT_TOOLKITS` in `bot-toolkits.ts`).
- **A plugin can attach to the HTTP server** through the app's surface field
  `attach`, which `attachPlugins` calls once the server exists. Browser and
  computer use it for their VNC sockets, and close their sessions in their
  own `stop`.
- **One turn lifecycle.** `turnLifecycle()` (`bots.settled.ts`) subscribes
  once to activity and to approvals. It emits `turn.started` when a
  conversation turns busy, and on idle runs the core settled steps and then
  each `turn.ended` listener, with the start time it recorded. Its `hooks`
  are given to the runtime when it opens and carry `message.received` and
  `tool.finished`. The boot step `plugins` starts the plugins and then the
  lifecycle with their listeners; there is no global.

## Why these shapes

- **Ids in `defaults`, not a flag per plugin.** One plugin can give
  different toolsets to different chats: code gives `code` to bots and
  `project` to project bots, and sandbox gives `sandbox` to bots but
  `coding` to neither. A yes/no per plugin cannot say that. The cost is that
  a default names an id the plugin's `toolsets` must build; `missingToolkits`
  warns at boot when one is not installed, and a test opens the real runtime
  and expects none missing.
- **One switch per plugin, not per toolset.** Every gated plugin today gates
  all its toolsets on one switch. A list or a per-toolset map is built when a
  plugin needs it.
- **Reinstall every plugin toolset.** The old list named the toolsets whose
  construction reads a setting. Nothing in the contract says which do, and
  rebuilding the rest is a few cheap objects over the same stores on a
  settings save. Asking each plugin to declare it would be one more field to
  get wrong.
- **`attach` is a surface field, not a contract socket.** Plugins start
  before the HTTP server exists, because the server must not take requests
  before the plugins are up, so `start` cannot attach a socket. An HTTP
  server is an app concept, like routes, so it belongs with `routes` in the
  app's `PluginSurface`, which the contract leaves to the host.
- **The lifecycle object exists before the runtime.** The runtime reads its
  hooks when it opens, but the plugins' listeners exist only after `start`,
  which needs the open runtime. Something must bridge the two. A global did;
  now `turnLifecycle()` is made first, its `hooks` go to the runtime, and
  `start` hands it the listeners. Adding a way to register hooks after open
  to `packages/agent` was the alternative; it changes the agent package's API
  for one caller.
- **`turn.ended` listeners still run after the core steps.** Deliveries,
  the bot list and notifications answer the owner; a plugin's listener may
  call a model (memory capture) or an outside service. Running them last
  keeps a slow or failing plugin from delaying the reply the owner waits for.
- **`featureOn` still says computer needs sandbox.** That rule is between
  two Settings switches: `features()` reports it to the client and
  `setFeature` refuses computer without sandbox. It names no toolset, so it
  stays with the switches.

## Consequences

- Once a plugin is registered in `plugins()`, its toolset reaches bots by
  adding its id to `defaults`; no bot-toolkit list changes.
- A bot's enabled toolsets are now ordered plugin defaults first, then the
  core's. The order sets the order of prompt sections, not what a bot can do.
- A runtime opened without `turnLifecycle().hooks` (tests, the default of
  `openAgentRuntime`) does not deliver `message.received` or `tool.finished`
  to listeners.
- Settings still restarts browser and computer sessions by name
  (`options.routes.ts`); moving that is separate.
