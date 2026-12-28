# ADR 0093: Answer on Home, a fourth level, and the tool pages move into the menu

- Status: **accepted** (builds on [0090](0090-bots-check-in-and-suggest-work.md),
  [0091](0091-home-is-the-one-list-of-open-work.md) and
  [0092](0092-a-watch-is-a-task-that-keeps-looking.md); the fallback-bot
  parts are superseded by [0103](0103-no-fallback-bot-the-owner-picks-a-default.md)); its Needs-you mapping is replaced by [0157](0157-home-flags-only-what-waits-on-the-owner.md)
- Date: 2026-12-13

## Context

An audit of the design against the code found gaps. A task that needed
the owner showed a line on Home, and the owner had to open it to
answer. A task could not change bots. A bot that stopped finding
anything kept being asked. Code that waited on the owner in an outside
engine left its task marked as working. The fallback bot was found by
its name. Bots set to work only when asked never followed up. The
sidebar still showed Code, Terminal, Computer and Browser as icons, and
the phone was pushed for work that did not need the owner.

## Decision

- **Approvals and questions are answered on Home.** A task in Needs you
  shows its cards under its row (`TaskWaitsInPlace` in
  `client/pages/tasks/TaskWaits.tsx`). The task page uses the same
  cards.
- **A fourth level, "Do it, tell me".** `act` in `shared/autonomy.ts`.
  In a task handed to such a bot, tools set to Ask run without an
  approval card: `start` in `tasks.work.ts` turns that on for the
  task's thread. Tools set to Ask (always) and vault use still wait
  for the owner.
- **A task can move to another bot** (`moveTask`, `POST
  /tasks/:id/move`). The new bot starts in a fresh thread and is given
  what the first bot reported.
- **A bot backs off.** After the number of check-ins in a row that
  found nothing (`QUIET_AFTER` in `shared/checkin.ts`), the bot is not
  asked again that day. A suggestion resets the count.
- **Every bot follows up.** `tickCheckins` runs the follow-up on stale
  waiting tasks for bots set to work only when asked; those bots still
  suggest nothing. (The fallback bot is gone, ADR 0103.)
- **Code that waits on the owner makes its task Need you.** A code run
  whose thread has `attention` set counts as a wait (`viewTasks`).
- ~~**The fallback bot is a flag, not a name** (`bots.home`).~~ Superseded
  by ADR 0103: there is no fallback bot; the column is now
  `bots.is_default`, the owner's default bot.
- **The origin of a task is shown** on its page (`originLine`).
- **Home has a Scheduled tab** that lists what bots do on a schedule;
  each row opens the Routines page.
- **Code, Terminal, Computer and Browser are in the account menu.** The
  sidebar's main rows are Home and Artifacts (`shell/nav.ts`). This
  replaces the footer link ADR 0091 gave Code.
- **The phone is pushed only for what needs the owner or went wrong.**
  The other events are off until the owner turns them on
  (`defaultEnabled` in `notifications.events.ts`).
- **A task's code names its engine** and links to the same thread there
  when the engine gives a link (`TaskCode`).

## Consequences

- "Do it, tell me" covers every tool set to Ask. The list of actions
  that always ask is the tools the owner set to Ask (always); there
  are no classes of action such as "sends" or "spends".
- Home fetches the thread of each task that needs the owner, one
  request per such task.
- An owner who relied on pushes for finished long replies, routine
  messages, code updates or bot messages must turn them on in Settings.
- The Scheduled tab reads routines. Routines stay their own page and
  their runs do not create tasks.
- A moved task loses its place in the first bot's thread; the first
  thread is kept but the task no longer points to it.

## Alternatives considered

- **Classes of action with a list that always asks.** This needs every
  tool, including connected ones, to say which class each call is in.
  Nothing reports that today, so a guess would approve the wrong calls.
- **Put waits on the task list response.** It would save the extra
  requests but copy the approval preview into every list read.
