# ADR 0144: The autonomy dial also sets the trust ceiling of the bot's own chat

- Status: **accepted** (amends [0096](0096-action-classes-watch-hooks-and-repository-check-ins.md) and [0098](0098-remove-the-old-surfaces.md))
- Date: 2026-12-23

## Context

ADR 0098 removed the YOLO switch and said the autonomy dial replaces it.
ADR 0096 gave the dial a trust ceiling, but only a task's thread got it
(`tasks.work.ts`). In the bot's own chat nothing set a ceiling, so every
call that was not allowed went to auto-review, which approves only what the
owner plainly asked for and is easy to undo, and then to an approval card.
The owner asked for the chat to stop nagging, the way a T3 Code thread does
at the permission mode it is set to: one level decides what runs without a
prompt, and only what is above it comes to the owner.

## Decision

- **The ceiling is part of the chat's config.** `agentConfig` in
  `bots.conversation.ts` puts `trustOf(bot.autonomy)` in the capability
  selection as `trust`; `compilePolicy` keeps it in the permissions doc.
  A chat is configured on every message, so moving the dial applies from
  the next message, with no switch to remember.
- **The gate reads it beside YOLO** (`trusted` in `packages/agent/src/gate.ts`).
  A call at or under the ceiling runs without a card when the newest
  message is the owner's. The row is marked as YOLO's is, "ran without
  asking".
- **What still comes to the owner** is unchanged from ADR 0096: `always`
  calls (delete, new credentials, vault use), calls a plan keeps for the
  owner personally, and anything above the ceiling that auto-review does
  not approve.
- **Where it never applies**: a run nobody watches, a turn another bot or
  a guest started, and an outside assistant borrowing the bot's tools
  (`outsideCallerConfig`).

## Consequences

- At "Do the safe part", the default, a chat no longer stops to write a
  file, a draft or a memory. At "Do it, tell me" it also sends, posts and
  runs commands without a card.
- "Only when asked" and "Suggest" give no ceiling, so those chats ask as
  before.
- The stored YOLO doc and `yoloByDefault` still work and are still set by
  nothing on the web.
- The Android app's copy of the dial's hints still says "In its tasks".

## Alternatives considered

- **Bring the YOLO switch back to the composer.** T3 Code has a per-thread
  control, but ADR 0098 removed ours because the dial answers the same
  question. Two controls for one decision is what it removed.
- **Set the YOLO doc when a chat starts**, as tasks do. A bot keeps one
  running chat, so a later move of the dial would not reach it.
- **Loosen auto-review's thresholds.** That trusts a model's guess more;
  the ceiling is a rule the owner chose and can read.
