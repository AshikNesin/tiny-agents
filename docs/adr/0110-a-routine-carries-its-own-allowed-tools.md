# ADR 0110: A routine carries its own allowed tools, approved by the owner's own click

- Status: **accepted** (amends [0086](0086-routines-run-on-a-one-minute-tick-and-post-into-the-chat.md))
- Date: 2026-12-16

## Context

A routine run is unattended (0086), so the gate refuses every tool on Ask:
nobody is there to approve it. The only way to let a run use the browser was
to set `browser_run` to Allow for the whole bot, which also stops the owner's
chats with that bot from asking. The bot had no way to offer anything
narrower, so when a run was refused it told the owner "there's no setting"
and ran the job in the chat instead, where each browser step asked.

## Decision

- **A routine stores its own allow list** (`routines.allowed_tools`,
  migration 0064). Its runs, the test run included, treat those tools as
  Allow (`bots.conversation.ts`, `allowed`). The list never reaches a chat,
  and never turns on a tool the bot has Off.
- **The bot asks for it with `allow`** on `create_routine` and
  `update_routine` (`packages/agent/src/toolkits/routines.ts`). A call with a
  non-empty `allow` plans `{ ask: true, personal: true }`.
- **`personal` is a new `GatePlan` field** (`approvals.ts`, `gate.ts`): only
  the owner's own click approves the call, the way a vault use already
  works. Auto-review, YOLO and "approve all on my next message" skip it.
  A standing permission for unattended work is the owner's decision, not a
  classifier's.
- **Some tools can't be listed** (`checkedAllow` in
  `routines.toolkit-store.ts`): askOnly tools, chat-only tools and vault
  fills. A vault fill keeps its own Use in routines switch.
- **Moving a routine to another bot clears the list**, since the owner
  approved it for one bot. Changing the prompt keeps it; the card shows the
  list on every create and update.

## Consequences

- The owner approves the browser for a daily check once, on one card,
  instead of once per step every day.
- `Channel.startUnattended` (`packages/plugin`) takes an optional `allow`.
- A refused run's "needs you" reason now points at the routine's allow list
  before the bot-wide setting.
