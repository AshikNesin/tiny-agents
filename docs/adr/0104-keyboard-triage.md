# ADR 0104: Keyboard triage in chat and on Home

- Status: **accepted** (amended 2026-12-15: Home arrival, row focus, Escape in the composer)
- Date: 2026-12-15

## Context

Chat had single-letter keys (`PageKeys` in `components/keys.tsx`), but
approvals, resetting context, making a bot and clearing Home all took the
mouse. Marking a task done waited for the server before the row moved.

## Decision

- **a and d answer the oldest waiting approval** in chat and on a task page,
  and the highlighted row's on Home. Each approval card registers its own
  approve and deny in `lib/approval-keys.ts`, so a key goes through the
  card's buttons (their pending state and error toast). The page aims the
  keys at one card (`useAimApprovals`), and only that card shows the A and D
  hints.
- **Shift+R resets context, not n.** ADR 0098 removed New chat and its `n`
  key; a bot keeps one running chat. Resetting drops what the bot remembers,
  so it takes a shifted key that is hard to hit by accident.
- **Alt+N opens New bot from anywhere** (`NEW_BOT_KEYS`). It is free in
  Chrome, Safari and Firefox, and works in a text field.
- **Home: j and k move a highlight, Enter opens, x marks done.** Enter is
  bound by the page itself (`useListKeysAroundFields` in `Tasks.tsx`) and only acts
  when focus rests on the page, so Enter on a button, link or field keeps
  doing what it does there; `PageKeys` only lists Escape and Enter.
- **Home decides once where the keyboard starts** (`useArrival` in
  `Tasks.tsx`), after the list first loads, and never takes focus later. When
  something needs you, the hand-over box stays unfocused and the first row is
  highlighted, so j, k, x, Enter, a, d and 1-4 work on the first key press.
  When nothing waits, the box takes focus on desktop, as before. `c` (or `/`)
  goes to the box, which shows a small `c` hint while unfocused; ↓ in the
  empty box goes back to the list; Escape leaves it.
- **The highlighted row holds focus** (`highlightProps` in `task-ui.tsx`),
  unless a field has it. a and d aim at that row's approval (its card alone
  shows the A and D hints), and 1-4 answer that row's question; a digit with
  no question on the highlighted row does nothing, so it never answers another
  row. When the row leaves its place (done, approved, answered) the highlight
  stays at the same index, on the row that moved up (`useInboxCursor`).
- **Home drops the brief line above the tabs**; the section headings and
  tab counts already carry its numbers. On desktop toasts sit bottom right,
  off the hand-over box; phones keep them at the top.
- **Needs you lists the oldest wait first** and a row keeps the time it was
  first seen waiting (`WaitStarts` in `lib/task-inbox.ts`), so answering one
  of a row's waits does not reorder the list under the pointer.
- **Escape leaves a message box.** In chat and on a task page, Escape in an
  idle composer blurs it; while a reply runs, the first Escape stops it and
  the second leaves the box. The composer does not take focus while an
  approval or question waits (`autoFocus` on `ChatComposer`, decided once the
  thread loads), nor on a page reached by a single-letter key
  (`markKeyboardDriving` in `components/keys.tsx`; a pointer press ends it),
  so the next key is a command, not text.
- **Marking done is optimistic with Undo** (`useTaskActions().markDone` in
  `queries/tasks.ts`): the cached list changes first, rolls back if the
  server refuses, and the "Marked done" toast's Undo puts the old status
  back. It reads nothing from the page, so Undo works after the task page
  has gone back to Home.

## Consequences

- A key press on the chat answers an approval without scrolling to it; the
  hint on the card shows which one.
- The keys show in the `?` sheet and the command palette like every other
  `PageKeys` command.
