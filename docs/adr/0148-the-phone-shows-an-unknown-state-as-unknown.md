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

**A state the app turns into words or a colour is a type with an `Unknown`
case.** `of(wire)` returns `Unknown` for a value the app does not have. No `when`
over such a type has an `else`, so a new case does not compile until every place
that shows it says something. The phone shows "unknown, update the app", because
the check below makes the server and an app that knows the state ship from the
same change.

**The wire fixtures hold every value.** `tests/server/mobile/wire-fixtures.test.ts`
writes `enums.json` beside the recorded responses, from the server's own types: a
value missing there does not typecheck. `WireFixturesTest` fails and names the
value when Android has no case for it. An enum the app does not read fails the
same way as a key it does not read.

**A change under `apps/web/src/shared/api/` runs the Android job.** Several
states are declared elsewhere (`packages/agent`, a plugin's contract). A new
value there changes `enums.json`, which is under `mobile/`, so it runs the job too.

## Consequences

- A new server state needs its Android case in the same pull request.
- An installed app that is older than its server says so where it would have
  guessed.
- A string stays a string when its fallback claims nothing: a hand-off status and
  a vault event show the raw word, an artifact kind gets the general icon.
- The kind of a routine's schedule is not covered. The list shows the server's
  own sentence for it, but the edit form still reads an unknown kind as a daily
  one ([#1004](https://github.com/ashiknesin/tiny-agents/issues/1004)).

## Alternatives considered

- **Generate the Kotlin types from the server's.** It would remove the second
  copy, but it needs a generator to build and maintain, and the words for each
  state would still be written by hand.
- **Refuse a response with an unknown value.** One new state would then hide a
  whole chat.
- **Keep strings, and give each `else` a neutral text.** Nothing would make the
  next `when` do the same.
