# ADR 0096: Action classes, watch webhooks, and check-ins that read the repository

- Status: **accepted**, the repository check-in sources are removed by the move to T3 Code only ([Code](../features/code.md)) (builds on [0090](0090-bots-check-in-and-suggest-work.md),
  [0092](0092-a-watch-is-a-task-that-keeps-looking.md) and
  [0093](0093-answer-on-home-and-the-fourth-level.md))
- Date: 2026-12-14

## Context

The design doc sorts every action into classes and lets the autonomy dial
decide which classes need the owner. Until now the dial only chose whether
a bot starts its own work, and "Do it, tell me" turned on YOLO for the
task's thread, which also ran tools marked Ask (always), though the dial's
hint said those still waited. The design doc also asks for watches that
fire at once from sources that can push, and for check-ins that read the
bot's sources, such as its repository.

## Decision

- **Action classes.** `actionClassOf` in `packages/agent/src/capabilities.ts`
  maps a tool to `look` (read only), `prepare` (easy to undo, seen by no
  one: the tool's `policy.prepare`), `commit` (anything else) or `always`
  (`askOnly` or vault). Prepare tools: sandbox and coding file writes,
  memory and artifact writes, code runs, the bot's own task list, copying
  an attachment into the sandbox. Deleting tasks, routines and memory is
  now `askOnly`, so it always asks.
- **The dial sets a ceiling.** YOLO now carries an optional ceiling
  (`upTo` on the YOLO doc). The gate runs a call without a card only when
  its class is at or under the ceiling, and never runs an `always` call
  that way (`withinTrust`). A task started for a bot at "Do the safe part"
  gets the `prepare` ceiling; "Do it, tell me" gets `commit` (`trustOf` in
  `shared/autonomy.ts`). The chat's own YOLO switch keeps no ceiling, as
  before.
- **Watch webhooks.** A watch can get a URL (`POST /tasks/:id/hook`). Only
  the token's hash is stored; making a new URL stops the old one. A POST
  to `/watches/hooks/:token` makes the bot look again at once, with the
  body passed as data from outside, not instructions. A watch fires at
  most once a minute, and not while it is still looking.
- **Repository check-ins.** For a bot with a repository, the check-in adds
  its open pull requests (with auto-fix state) and the reviews on that
  repository to what it gathers. These come from the app's own tables,
  so the check-in stays free, and a change there makes the bot look again.

## Consequences

- A bot at "Do the safe part" no longer stops on a card to write a file
  or add a to-do inside its task; it still stops before sending,
  running commands or anything public.
- A delete that was set to Allow now asks. That follows the design doc's
  "always ask: delete data".
- Webhook URLs are unsigned. The token is the only secret, as with an
  unsigned routine webhook.

## Alternatives considered

- **Signed watch webhooks.** Routine webhooks can be signed; watches can
  add that later if a source needs it.
- **Calling GitHub at each check-in.** That costs a request per bot five
  times a day. The tables the auto-fix loop and reviews keep are enough
  to notice a change.
