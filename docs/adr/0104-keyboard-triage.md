# ADR 0104: Keyboard triage in chat and on Home

- Status: **accepted**
- Date: 2026-12-15

## Context

Chat had single-letter keys (`PageKeys` in `components/keys.tsx`), but
approvals, resetting context, making a bot and clearing Home all took the
mouse. Marking a task done waited for the server before the row moved.

## Decision

- **a and d answer the chat's oldest waiting approval.** Each approval card
  registers its own approve and deny in `lib/approval-keys.ts`, so a key goes
  through the card's buttons (their pending state and error toast). The chat
  aims the keys at one card, and only that card shows the A and D hints.
- **Shift+R resets context, not n.** ADR 0098 removed New chat and its `n`
  key; a bot keeps one running chat. Resetting drops what the bot remembers,
  so it takes a shifted key that is hard to hit by accident.
- **Alt+N opens New bot from anywhere** (`NEW_BOT_KEYS`). It is free in
  Chrome, Safari and Firefox, and works in a text field.
- **Home: j and k move a highlight, Enter opens, x marks done.** Enter is
  bound by the page itself (`useListKeysAroundFields` in `Tasks.tsx`) and only acts
  when focus rests on the page, so Enter on a button, link or field keeps
  doing what it does there; `PageKeys` only lists Escape and Enter. Home
  opens with the hand-over box focused, so Escape there leaves the box and
  the list keys work.
- **Marking done is optimistic with Undo** (`useMarkDone` in
  `queries/tasks.ts`): the cached list changes first, rolls back if the
  server refuses, and the "Marked done" toast's Undo puts the old status
  back. It reads nothing from the page, so Undo works after the task page
  has gone back to Home.

## Consequences

- A key press on the chat answers an approval without scrolling to it; the
  hint on the card shows which one.
- The keys show in the `?` sheet and the command palette like every other
  `PageKeys` command.
