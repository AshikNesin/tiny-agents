# 0066: A composer keeps its draft until the send is accepted

- Status: **accepted**
- Date: 2026-12-06

## Context

The chat composer (`apps/web/src/client/components/ChatComposer.tsx`) and the
Code composer (`apps/web/src/client/pages/code/Composer.tsx`) did the same
jobs twice: the token under the caret, the suggestion keys, caret placement,
tool picks and the send. They sent in opposite ways.

- Chat cleared the box first, sent, and on a refusal stitched the sent text
  back in front of whatever was typed meanwhile, re-staged the sent files and
  merged the tool picks back (`restoreRefused`).
- Code kept the draft until the send was accepted, then took out only what
  was sent and kept anything typed meanwhile (`unsentText`, from "Code
  composer keeps what you type while a message is still sending").

Two policies for one action mean two sets of bugs and two mental models.

## Decision

Both composers use `useComposer` (`apps/web/src/client/lib/use-composer.ts`),
and it has one send policy, Code's:

- The draft, its staged files and its tool picks stay until the send is
  accepted. `useDraft().submit` blocks a second send of the same draft while
  one is out.
- Once accepted, only what was sent goes: `unsentText` keeps text typed
  meanwhile, and files staged, uploads that failed, and tools picked meanwhile
  (even one removed and picked again) stay.
- If the send is not accepted, nothing moves: the text is still in the box.
  A send port answers `"kept"` for that (`OwnerSendOutcome` in
  `apps/web/src/client/store/chats.ts`, which said `"restored"` when the
  composer had to put text back).
- "Accepted" means someone else now holds the message. For chat that is the
  server, or, while the browser is offline, the chat store: it answers
  `{ queued }` at once, shows the message as an offline Echo and resends it
  when the connection is back. The box clears, so the owner can queue the next
  one. If the server refuses a queued message once online, `queued` settles
  `"kept"` and the composer puts its text and mentions back ahead of anything
  typed since (`putBackRefused` in `apps/web/src/client/lib/composer-draft.ts`),
  and its files and tool picks with them (`useComposer().putBack`). It waits
  for a newer send still out, so that send's text is taken out first. The text
  writes through the stored draft, so it comes back even if the chat was left;
  the files and tools come back only while the same chat is open.

## Why

- Never losing text needs no repair step. Clearing first means the text exists
  only in the in-flight request; getting it back takes a merge
  (`restoreRefused`) that has to rebuild mention positions and file chips, and
  any path that misses the merge loses the message.
- The draft is already in browser storage per bot or thread, so keeping it
  there also covers leaving the page mid-send: the text is waiting on return.

## Alternatives that lost

- Hold the draft until an offline message is really delivered. Simplest, but
  it locks the box for as long as the browser is offline, so the owner could
  not queue a second message, which chat could do before.
- Let a refused queued message come back through a callback passed into the
  store's send. An optional callback can be forgotten; an outcome type the
  composer must narrow (`"sent" | "kept" | { queued }`) cannot.

- Chat's clear-first policy for both. The box empties at once, which feels
  faster, but every failure path must restore correctly, and Code had already
  moved away from it on purpose.
- Keep two policies behind an option. That keeps both bug surfaces and the
  difference between the two screens, the thing this change removes.

## Consequences

- In chat the sent text shows twice while the request is out: in the Echo
  bubble and still in the box, until the server accepts it (usually a few
  milliseconds).
- Offline, chat still queues several messages as Echoes. The one place text
  is put back after the box cleared is a queued message refused later; its
  files are not re-staged (they stay uploaded), only its text and mentions.
- `restoreRefused` is gone; `putBackRefused` keeps its text half for the
  queued case.
