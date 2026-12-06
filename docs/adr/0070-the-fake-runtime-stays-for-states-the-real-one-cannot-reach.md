# 0070: The fake runtime stays for states the real one cannot reach

- Status: **accepted**
- Date: 2026-12-06

## Context

An architecture review proposed moving the server's route and engine tests
off `FakeRuntime` (`tests/server/fixtures/runtime.ts`) and onto the real
runtime that `openAppRuntime` opens on in-memory SQLite with a scripted
model. The case for it: AGENTS.md says to mock only a boundary this process
does not own, and the agent runtime is owned. `FakeRuntime` mocks every name
in `FAKE_METHODS`, `createScript` rebuilds how a transcript looks after a
reply, a refusal, a block or a stop, and each runtime method a route starts
using needs a new fake entry.

A closer read showed the case was weaker than it looked:

- The test file with the most call assertions,
  `tests/server/routes/bots.routes.test.ts`, already opens the real runtime.
  It spies on it with `spyOnRuntime`; it does not use the fake.
- Where the fake does carry assertions, it is there to force a moment on cue:
  - `tests/server/api/routines/routines.engine.test.ts` forces a crash
    between submit and chaining, a redelivered job, a submit that throws, a
    model removed from the catalog, and a run blocked by a refused tool or by
    the tool-call limit.
  - `tests/server/api/bots/bots.stream.test.ts` holds a YOLO read open with a
    deferred promise to test what is buffered while a stream starts, and
    makes `yolo` throw to test that a failed start stops what it started.
- The real runtime cannot be made to stop at those points. A test that wanted
  them would still need a fake, or would wait on timing and become slower and
  less exact.
- Most other files that install the fake make no call assertions. They use it
  as a cheap runtime that is never asked anything.

## Decision

- **`FakeRuntime` stays.** It is the second adapter at the runtime's seam,
  beside the real runtime, and it earns its place by reaching states the real
  one cannot reach on cue.
- **A test that only needs "the bot answered" uses the real runtime.** That
  means `openAppRuntime`, with a `reply` or `respondWith` script, asserting the
  saved row and the reply text. New tests start there, and existing tests move
  when they are touched for another reason.
- **A test that needs a precise failure or ordering point uses the fake.**
  It asserts what the code under test does at that point. It does not assert
  which runtime methods were called.

## Alternatives that lost

- **Move every fake-using test onto the real runtime.** This rewrites many
  test files for a gain concentrated in a few of them. It removes the only
  way to test the crash and race windows above. Its speed cost was never
  measured against `pnpm check:test-slack`.
- **Delete `createScript` and keep the rest of the fake.** The routine
  completion tests (`routines.engine.test.ts`, "completion watcher") read
  refused, blocked and stopped replies through it. Removing it moves the same
  transcript shapes into each test.

## Consequences

- An architecture review should not propose replacing `FakeRuntime` again
  unless the real runtime gains a way to stop at a chosen point, such as an
  injectable store or a step hook.
- `FAKE_METHODS` grows when a route under a fake test uses a new runtime
  method. That cost is accepted.
- AGENTS.md's "mock only a boundary this process does not own" stays the
  default. This ADR is the recorded exception for these timing and failure
  states.
