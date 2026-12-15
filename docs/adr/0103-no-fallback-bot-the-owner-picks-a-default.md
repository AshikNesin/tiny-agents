# ADR 0103: No fallback bot; the owner picks a default bot

- Status: **accepted** (supersedes the Home bot of
  [0088](0088-a-task-is-handed-work-with-its-own-thread.md) and the
  fallback-bot parts of [0093](0093-answer-on-home-and-the-fourth-level.md))
- Date: 2026-12-15

## Context

ADR 0088 sent a hand-over that matched no bot to a "Home" bot, and
created that bot whenever it was missing. An owner who deleted it got it
back on the next unmatched hand-over, and the copy "No bot matched, so
Home took it" named a bot they never made. The owner mostly talks to one
bot of their own and wants unmatched work to go there.

## Decision

- **The app never creates a bot.** `handOver` in `tasks.work.ts` picks
  from the bots that exist. With no bot at all it refuses with 409 and
  says to create one; Home shows an inline "Create your first bot"
  prompt instead of handing over.
- **The owner picks one default bot.** `bots.is_default` (renamed from
  `home` by migration 0063, so no row is lost) marks it. `setDefault` in
  `bots.service.ts` clears the flag on every other bot in the same
  transaction, so at most one bot is the default. "Make default" is in
  the bot's sidebar menu and in its settings (`DefaultBotRow`). A star
  (`DefaultBotMark`) marks it in the sidebar and in the Home and ⌘K bot
  pickers.
- **Where a hand-over goes.** A bot the owner chose takes it (`chosen`).
  Otherwise the router's pick takes it (`matched`, with its
  `alternative`). When the router picks none or no model answers,
  `defaultOrMostUsed` gives it to the default bot (`default`), else to the bot
  the owner has handed the most work to, ties going to the most
  recently active bot (`usual`).
- **The default bot is picked first.** Home's picker starts on it, and
  ⌘K's bot list puts it first. Auto is one pick away in both.
- **The default bot checks in like any other bot.** The fallback bot's
  exemption in `tickCheckins` is gone; its autonomy decides.

## Consequences

- An owner with bots never sees work go to a bot they did not make.
- With no default and no history, an unmatched hand-over goes to the
  most recently active bot, which may be a surprise; the toast names it
  and the task can be moved.
