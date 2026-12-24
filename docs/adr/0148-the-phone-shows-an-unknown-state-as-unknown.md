# ADR 0148: The phone shows an unknown state as unknown

- Status: **accepted**
- Date: 2026-12-24

## Context

The Android app is a second client written by hand. When the server gained a
state, nothing on the Android side failed, and the app turned the new value into
one it knew: a tool step became "done", a reply became finished, a routine run
became "failed", and a task disappeared from the open list. 20 of the 32 commits
that repaired Android drift landed after the wire fixtures existed
(`docs/research-notes/agent-pitfalls-2026-12-23/evidence/git-history.md`,
section 6). The fixtures record real responses, so they only hold the states one
recorded chat happened to reach.

The Android job also skipped a pull request that changed only the wire types.

## Decision

**The states in `wire/enums.json` are types with an `Unknown` case.** `of(wire)`
returns `Unknown` for a value the app does not have. No `when` over such a type
has an `else`, and a count or a colour goes through such a `when`, so a new case
does not compile until each of those places says something. The phone shows
"unknown, update the app", because the check below makes the server and an app
that knows the state ship from the same change. Other enums the app reads are
still strings; Consequences names them.

**The wire fixtures hold every value of those states.**
`tests/server/mobile/wire-fixtures.test.ts` writes `enums.json` beside the
recorded responses, from the server's own types. A value missing there does not
typecheck, except a routine run status or a task state: the test takes those from
the web's label maps, so `pnpm test` catches a new one and `pnpm verify:static`
does not. `WireFixturesTest` fails and names the
value when Android has no case for it. An enum the app does not read fails the
same way as a key it does not read.

**A change under `apps/web/src/shared/api/` runs the Android job.** Several
states are declared elsewhere (`packages/agent`, a plugin's contract). A new
value there changes `enums.json`, which is under `mobile/`, so it runs the job too.

## Consequences

- A new server state needs its Android case in the same pull request.
- An installed app that is older than its server says so where it would have
  guessed.
- A folded group of routine runs counts the unknown ones beside the failed ones.
  The server sends a run card only for a run that needs attention, so an unknown
  one probably does too.
- The live view is not covered. An unknown `phase` reads "Opening the browser", an
  unknown `driver` "Live, watching", and an unknown `mode` opens the picture.
- These are not in `enums.json` yet either, so this check misses a new value:
  - Tasks: a task's status and priority, a hand-off's status, `routed`, a watch's
    kind, and the role of a message in a task's thread.
  - Chat: a tool's `approval`, credential and takeover status, a peer's kind, a
    queued message's mode, an attachment's kind and status.
  - Schedules: a run's trigger, its status in the schedule sheet, and the
    schedule's kind.
  - Elsewhere: an artifact's kind, a vault item's kind, an audit outcome, a vault
    backend's state, a notification's category and `deliverTo`.

  Some fall back to something that claims nothing: a hand-off's status and an audit
  outcome show the raw word, and an artifact's kind gets the general icon.

- The schedule list shows the server's own sentence for an unknown kind, but the
  edit form reads it as a daily one ([#1004](https://github.com/ashiknesin/tiny-agents/issues/1004)).

## Alternatives considered

- **Generate the Kotlin types from the server's.** It would remove the second
  copy, but it needs a generator to build and maintain, and the words for each
  state would still be written by hand.
- **Refuse a response with an unknown value.** One new state would then hide a
  whole chat.
- **Keep strings, and give each `else` a neutral text.** Nothing would make the
  next `when` do the same.
