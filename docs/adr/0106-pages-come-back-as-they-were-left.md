# ADR 0106: Pages come back as they were left

- Status: **accepted** (amends [0061](0061-one-stream-connection-per-tab.md))
- Date: 2026-12-15

## Context

Every page read was fetched on mount and dropped on leave (`RESOURCE_QUERY`
had `staleTime: 0` and `gcTime: 0`, kept from the React Query rewrite only to
preserve the old behaviour). Going back to Home showed its skeleton again, and
the Needs-you cards then loaded one by one, pushing the list down. The app
scrolls an inner element, so the browser never restored a scroll position:
Back from a task or a chat put the owner at the top, or at the bottom of a
chat, wherever they had been reading. Every change of the tab's stream
subscriptions reopened its one connection, app-wide feed included, which then
re-sent its snapshot and refetched the bot list on every navigation.

## Decision

- A page read stays cached for 5 minutes and counts as fresh for 5 seconds
  (`RESOURCE_QUERY` in `apps/web/src/client/queries/resource.ts`). A return
  shows the cached data at once and refreshes it in the background; the event
  feed still invalidates what changed. Writes that carry a secret keep
  `gcTime: 0` (`useSecretMutation`).
- Home shows its list once the Needs-you cards have what they show
  (`useWaitsSettled` in `queries/tasks.ts`, capped at 1.5 s), so it appears in
  one piece. A task thread that waits on the owner is not polled.
- Each history entry remembers its scroll position (`lib/scroll-memory.ts`):
  the page scroller in `AppShell` by offset, a `Transcript` by the message at
  its top. Back and reload put it back; a new visit starts at the top, or a
  chat at its newest message.
- The app-wide feed (`/api/v1/events`) has its own connection for the app's
  lifetime (`forLife` in `lib/sse.ts`). Page streams share a second one: a new
  stream reopens it at once (it needs its snapshot), and a stream that closes
  while others stay is dropped after 250 ms, so a navigation reopens it once.
  This reverses 0061's one connection per tab: a tab holds two.
- Reopen, pause/resume and a bot rename show at once and roll back with a
  message if the server refuses; deleting a schedule is held for Undo like a
  task (ADR 0105, `lib/held-delete.ts`).

## Consequences

- Two thread pages side by side hold four of HTTP/1.1's six connections.
- Data can be up to 5 seconds old on a return before its background refresh
  lands, where no event invalidated it.
