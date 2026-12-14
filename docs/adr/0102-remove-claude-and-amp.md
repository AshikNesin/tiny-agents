# ADR 0102: The Claude subscription harness and the Amp worker are removed

- Status: **accepted** (supersedes [0008](0008-claude-code-engine.md),
  [0010](0010-claude-worker-runs-on-the-sandbox.md),
  [0012](0012-claude-code-coding-mode.md),
  [0018](0018-claude-plan-transcripts-are-durable-entries.md) and
  [0069](0069-a-plugin-declares-its-provider-kind.md); supersedes the Claude
  parts of [0014](0014-tool-gate-and-engine-seam.md),
  [0016](0016-models-are-owner-data.md),
  [0033](0033-decisions-from-comments-agent.md),
  [0042](0042-code-threads-use-shared-connections.md),
  [0057](0057-drop-shelley.md) and
  [0060](0060-a-small-core-and-plugins.md), and the Amp worker of
  [0084](0084-code-workers-and-app-enforced-finish.md))
- Date: 2026-12-14

## Context

ADR 0008 let bots answer on the owner's Claude Pro or Max plan by driving
Claude Code on the sandbox, and ADR 0012 added a Claude Code harness to the
Code page. Both ran through the Claude worker, a daemon the app uploaded to
the sandbox, and both were opt-in behind the `claude-code` plugin (ADR 0060).
ADR 0100 made T3 Code the place a bot's code work runs, so the Claude Code
harness had no job left, and the owner chose to drop the Claude plan path for
bots' own turns with it rather than keep a second engine for one provider.

ADR 0084 added Amp (ampcode.com) as the first outside worker, driven over
Amp's thread REST API with a personal access token. With T3 Code as the
outside worker that code work goes to, the owner dropped Amp too.

## Decision

- **All Claude subscription support is removed.** That is
  `packages/claude-code` (the bot harness), `packages/claude-worker` (the
  sandbox daemon on the Agent SDK), the Code page's Claude Code driver, the
  `claude-code` plugin, the `claude-plan` provider kind with its Settings →
  Models card (status, sign-in, fallback, max turns), and the Claude worker's
  install in the sandbox image. The sandbox's MicroVM bridge now runs on the
  image's own Node.
- **The Amp worker is removed.** That is `packages/amp`, the `amp` plugin
  and its `ampAccessToken` setting on the Outside workers card.
- **The sockets only Claude filled go with it.** No plugin uses them, so
  keeping them would be dead code:
  - the agent's bot harness socket (`HarnessPlugin`, `HarnessEngine`,
    `EngineHost`, the plugin's `harnesses` field), the `engine` on provider
    kinds, catalog models and routes, and the `no_harness` reason. pi is the
    one engine the runtime talks to.
  - the app's `providerKinds` and `terminalLines` plugin surfaces, and the
    terminal's `run` preset.
  - the `PLUGINS` opt-in list. No opt-in plugin is left, so the variable is
    no longer read; a server that still sets it starts as before.
- **Kept:** the Code page's `HarnessInstance` contract (Native and T3 Code),
  the five-verb `CodeWorker` contract of ADR 0084 that T3 Code uses, the
  `codeHarness` and `codeWorker` plugin surfaces, and
  `harnessTools`, the tool surface ADR 0081 lends to an outside assistant.
  The guard that refuses a Claude.ai sign-in token (`sk-ant-oat…`) pasted as
  an API key stays, and now points at an Anthropic API key instead.
- **Existing data is migrated** by `apps/web/drizzle/0061_remove_claude_and_amp.sql`:
  - Claude plan accounts and their models are deleted. A bot on one of those
    models has no model afterwards and answers on the default model, as any
    bot with no model does. A model role set to one is cleared and falls back
    to its default.
  - A project whose default agent was Claude Code gets Native (`pi`), and its
    default model is cleared.
  - A project whose default agent was Amp gets Native too, its Amp project
    setting (`settings.workers.amp`) is dropped, and the saved Amp access
    token is deleted.
  - Claude Code and Amp threads keep their rows and still list. Opening one
    says its coding agent is not connected: the transcript lived on the
    sandbox worker or at ampcode.com.
  - A bot conversation that ran on the Claude plan keeps its `claude.*`
    entries in the store, but pi does not show them, the same as when a bot
    moved from the plan to pi before.

## Consequences

- Bots answer through pi on a provider account; there is no subscription
  path. Code work runs in T3 Code or Native.
- The runtime, the plugin contract and the models package are smaller: one
  engine, no engine field, no per-kind rules.
- Adding a second bot engine or a plugin-owned provider kind later means
  designing the socket again; ADRs 0014, 0060 and 0069 record the earlier one.
- Lint rules R11 and R14 no longer name the Claude packages, and the retired
  module list no longer guards their old files.
