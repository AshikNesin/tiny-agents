# 0067: Owner-only tools are checked once, in the gate

- Status: **accepted**
- Date: 2026-12-06

## Context

Five stores behind bot tools (tasks, routines, memory, self-improve, the bot
builder) each asked `ownerTurnOf` (`apps/web/src/server/api/bots/bots.owner.ts`)
whether the turn was the owner's own, and each refused with its own text. The
rule was the same in all of them: the tool runs only when a person who owns the
bot wrote the turn's message, in a chat no guest shares. A new store had to
remember to copy it, and nothing failed when one did not.

`conversationOwner` also read the routines plugin's tables (`routines`,
`routineRuns`) to say which bot owns a routine run's conversation, so the bots
feature knew the routines feature by name.

## Decision

- **A tool declares `ownerOnly: true`** (`tool()` in
  `packages/agent/src/toolkit.ts`). The mark rides on the tool's registration,
  next to its gate hooks, and `ownerOnlyOf` (`packages/agent/src/gate.ts`)
  reads it. Every gate call says whether its tool is owner-only (`GateCall.ownerOnly`,
  set by `gateExtension` for pi and by `harnessTools` for other harnesses).
- **The gate checks it** after the budget and run-cap checks and before plugin
  hooks, the plan and any approval, with one port, `isOwnerTurn`, and one
  refusal text. The answer is memoized with the step, so a replay after a
  restart reuses it. `isOwnerTurn` is required on `ToolGate` and
  `AgentRuntime.open`; the app sets it from `isOwnerTurn` in `bots.owner.ts`,
  and `openAgentRuntime` takes no override.
- **The stores keep only their data logic.** Each still looks up which bot owns
  the conversation, because that is whose rows it reads and writes.
- **A plugin can say which conversations it owns** through the app's surface
  field `ownsConversation`, which `pluginConversationOwner`
  (`apps/web/src/server/plugins.ts`) asks in plugin order after a bot's own
  chat and before bot-to-bot deliveries. Routines answer for their runs
  (`apps/web/src/core-plugins/routines/server/routines.owner.ts`).

## Why these shapes

- **A mark on the tool, not a list in the core.** Which tools touch the
  owner's private data is the toolkit author's knowledge. A list in the gate or
  the app would be another hand list (ADR 0062 removed those).
- **Not on `ToolInfo` or `policy`.** `ToolInfo` is sent to the web client and
  the Android app; the mark changes no screen, so it stays off the wire.
- **In the gate, not a core tool hook.** Plugin hooks are optional and replaced
  wholesale by a runtime's `hooks` option, and their refusal names a plugin. A
  safety check is a required input (rules table), and the gate already runs for
  every harness.
- **Before the approval card.** A shared chat used to show the owner an
  approval card for `update_instructions` or `create_bot`, and only then
  refuse. Refusing first asks nobody for a call that cannot run.
- **One text.** The tools differ in what they touch, not in why they refuse.
  The specific wording (for example "This turn is routine-fired") is gone; the
  model reads the same reason for every owner-only tool.
- **`ownsConversation` is a surface field, not a contract field**, like
  `attach` in ADR 0062: a conversation owned by a bot is an app concept, and
  the contract package knows no bots. The owner kind stays `"routine"` in
  `ConversationOwner`, because callers (code handoffs, routine progress) read
  `routineId`; widening it to any plugin's kind waits for a second plugin.

## Left alone, on purpose

- **Vault** (`vault.broker.ts`) passes who is asking (bot, shared, unattended)
  to per-item rules in `planUse`: a shared chat may use items shared with it.
  That is not owner-only.
- **Code** (`code.bots.ts`) refuses starting, steering and reading coding
  agents only in a chat shared with guests; a routine run may start one. A
  different rule.
- **Reads that are not owner-only**: `read` of self-improve's instructions,
  memory's `list` (empty for a shared bot through `memoryEnabled`), artifacts,
  skills and vault requests look up the owner only to find the bot's rows.
- **`save_routine_progress`** needs a routine run, the opposite rule; its store
  still checks it.

## Consequences

- An owner-only tool in a conversation no bot owns is refused with the same
  text, where self-improve, memory and the bot builder used to say they were
  "not available".
- An owner-only tool costs one owner lookup in the gate, and one more in a
  store that works on the bot's own data; the task store is global and looks
  up no owner.
- `openTestRuntime` (`packages/agent/src/testing.ts`) treats every turn as the
  owner's unless a test passes `isOwnerTurn`.
