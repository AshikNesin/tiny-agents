# ADR 0107: A steer gets its own answer, and the open chat is searchable

- Status: **accepted**
- Date: 2026-12-15

## Context

With a reply running, the owner can steer it (Enter) or queue a message for
after it (Alt+Enter). When both waited at the end of a turn, pi-durable's
`applyBoundary` handed the steer and the queued messages to the model in one
batch, and the model answered only the last one: the steer was lost. ADR 0033
keeps follow-ups batched (`followUpMode: "all"`, issue #396), so the fix
cannot be to answer follow-ups one at a time.

The ⌘K palette found past chats by title, but nothing searched the chat the
owner was in. The past-chats search log (`chat_log`) only fills when memory is
on and a turn has ended, so it cannot back an owner-facing search.

## Decision

- **A final boundary takes steers alone when there are any.** A pnpm patch
  of `@earendil-works/pi-durable` (`patches/`) changes `applyBoundary` in
  `dist/harness/inbox.js`: at a final boundary the follow-ups join only if no
  steer is waiting. The steer is answered first; the queued messages, still
  batched together, start the next run. Remove the patch once pi-durable
  ships the same ordering.
- **`GET /bots/:id/search?q=` reads the open chat's transcript**
  (`searchChat` in `chats.service.ts`): user and assistant messages holding
  every word typed, newest first, at most 20. The palette shows them as
  `This chat` (`live-chat-commands.ts`, reading the query from the shell's
  palette store), and a pick opens `/chats/<id>?message=<id>`, which
  `useMessageJump` (`lib/message-jump.ts`) follows by loading earlier pages.
- **Reset context undoes through rewind.** `rewindChat` accepts the newest
  reset marker when it is the chat's last message, so the reset toast's Undo
  forks the chat back to before the marker; the reset chat stays as a past
  chat, like any rewind.

## Consequences

- An upgrade of pi-durable must re-apply or drop the patch; pnpm refuses to
  install if the patched file moved.
- Search scans the whole transcript per request; fine at chat sizes, and the
  palette waits 200 ms after typing before it asks.
