# ADR 0091: Home is the one list of open work

- Status: **accepted** (builds on [0089](0089-home-is-the-landing-page-and-a-task-has-a-page.md)); its Home sections are replaced by [0157](0157-home-flags-only-what-waits-on-the-owner.md)
- Date: 2026-12-13

## Context

After ADR 0089 the app had two lists of what is going on: Home, and an
"Active" section in the sidebar that repeated the bots and coding
threads Home already shows. Pull request reviews were on neither; they
could only be found in the Code app. Code also sat in the sidebar's
main rows although most coding now starts from a task.

## Decision

- **The sidebar's Active section is removed.** Home is the only list of
  open work. The sidebar keeps Search, Home, projects and bots. The bots
  list shows every bot, busy or not, with what waits on you beside its
  name (`groupBots` in `client/lib/bot-groups.ts`).
- **An open pull request review is a row on Home.** A review being read
  is under Working; a review that is ready is under Ready for review.
  The row opens the review in the Code app. Archived reviews are left
  out. The rows come from the reviews the Code app already lists
  (`inboxSections` in `client/lib/task-inbox.ts`); no review is copied
  into the tasks table.
- **Code moves beside Terminal, Computer and Browser**, as a small link
  at the bottom of the sidebar. The collapsed rail still shows it as a
  row. No page is removed.
- **No data is moved.** Bots, their chats, tasks, coding threads and
  reviews keep their tables. Open work from before the revamp already
  shows on Home because Home reads those tables.

## Consequences

- A review row is not a task: it has no thread of its own on a task
  page and cannot be handed to a bot from Home.
- The Code app, the Routines page and the bot chat stay. They own
  things Home does not replace: starting a coding thread, project
  settings, files and the terminal; schedules; talking to a bot as it
  types.
- Nothing was archived. The plan said to archive old work that was not
  carried over, and there turned out to be none.

## Alternatives considered

- **Copy each review into the tasks table.** Then a review could be
  handed over like any task, but two records of one review must be kept
  in step, and a review already has its own page.
- **Delete the Code app and Routines page.** They have no replacement
  yet, so deleting them would remove working features.
