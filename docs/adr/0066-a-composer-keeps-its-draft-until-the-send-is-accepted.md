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
  meanwhile, and files staged or tools picked meanwhile stay.
- If the send is not accepted, nothing moves: the text is still in the box.
  A send port answers `"kept"` for that (`OwnerSendOutcome` in
  `apps/web/src/client/store/chats.ts`, which said `"restored"` when the
  composer had to put text back).

## Why

- Never losing text needs no repair step. Clearing first means the text exists
  only in the in-flight request; getting it back takes a merge
  (`restoreRefused`) that has to rebuild mention positions and file chips, and
  any path that misses the merge loses the message.
- The draft is already in browser storage per bot or thread, so keeping it
  there also covers leaving the page mid-send: the text is waiting on return.

## Alternatives that lost

- Chat's clear-first policy for both. The box empties at once, which feels
  faster, but every failure path must restore correctly, and Code had already
  moved away from it on purpose.
- Keep two policies behind an option. That keeps both bug surfaces and the
  difference between the two screens, the thing this change removes.

## Consequences

- In chat the sent text shows twice while the request is out: in the Echo
  bubble and still in the box, until the server accepts it (usually a few
  milliseconds).
- While offline, chat used to let you send several messages that waited for
  the connection. Now the first one holds the draft, with the box locked for
  sending, until it goes; you can keep typing, but not send a second.
- `restoreRefused` is gone.
