# Plan: make repeated agent mistakes impossible, round 11

Status: for review. Nothing here is built. Execution starts on the owner's go and
follows the Autopilot-full playbook of pstack: one owner per PR, branches off main,
never stacked, a verifier that did not write the code, merge only after green checks.

Measured on main at `b2313509` on 2026-12-23. "Measured" means a script in
`tools/` produced it. "Inferred" means a reading of measured data.

## The finding that orders everything else

Ten earlier rounds added 26 gates and 36 lint rules. The share of commits that
correct an earlier commit did not fall. It was 36 to 43% in the first four weeks,
dipped to 23 to 24% in the two weeks a rewrite added many small feature commits,
and has been 38 to 47% every week since the first big round on 27 Nov (measured,
`evidence/git-history.md`).

Three facts explain most of it.

1. Nothing waits for the checks. Of 101 PRs merged since 15 Dec, 78 merged while
   Tests was still running, and 32 of those then failed. Median time from open to
   merge is 1.1 minutes; median CI time is 11.4 minutes. Main was red on 52 of 107
   pushes (measured, `evidence/pr-reviews.md` section 5).
2. A rule that names one syntax is copied around. R19 bans check-then-insert; ten
   read-await-act races were fixed on 22 Dec (#961). What held was one door plus a
   type or table: 0 step-up fixes after the route access table, 1 SSRF fix after
   the outbound guard (measured counts, inferred cause).
3. Every PR edits the same few bookkeeping files. Since 1 Dec, of 270 merged PRs:
   ADR index 69, Android version file 63, Android changelog 62, `rules.md` 46.
   Two agents working at once collide there before they collide in product code.

So this round adds no detector. Each PR below removes a way to be wrong, and
PR 1 makes the existing checks count.

## Done means

| Metric                                              | Now              | Target, two weeks after the last PR lands | Probe                                  |
| --------------------------------------------------- | ---------------- | ----------------------------------------- | -------------------------------------- |
| PRs merged before their checks finished             | 78 of 101        | 0                                         | `tools/ci_logs.py`                     |
| Pushes to main with Tests red                       | 49%              | under 10%                                 | `tools/ci_shape.py`                    |
| Merge gate failures from `VERSION_CODE`             | 7 of 13          | 0                                         | `tools/ci_logs.py`                     |
| PRs touching the ADR index or Android version files | 69 and 63 of 270 | 0                                         | `tools/ci_shape.py`                    |
| Corrective share of commits, weekly                 | 38 to 47%        | under 25%                                 | `tools/githist.py`, `tools/analyze.py` |

The last row is the outcome. If the first four hit and it does not move, the
premise of this plan is wrong and the next step is to re-read the corrective
commits, not to add rules.

## PRs, in landing order

All eight branch from main and are independent, except that PR 1 needs one
repository setting only the owner can change.

| PR  | Change                                                                       | Class it closes                 | Depends on    |
| --- | ---------------------------------------------------------------------------- | ------------------------------- | ------------- |
| 1   | Checks gate the merge; agents arm auto-merge                                 | main red, "not this PR"         | owner setting |
| 2   | Android version and changelog are written at release                         | version collisions              | none          |
| 3   | ADR index is generated                                                       | index drift, number taken twice | none          |
| 4   | A package imports only what its manifest declares                            | wrong-layer imports             | none          |
| 5   | A schema must equal its type, both ways                                      | list declared twice             | none          |
| 6   | Android shows an unknown state as unknown, and its tests run on wire changes | Android drift                   | none          |
| 7   | A status row changes only through its state machine                          | read-await-act races            | none          |
| 8   | Core may not import a plugin; shrink-only list                               | core edited for a plugin        | none          |

### PR 1: `ci: checks gate the merge`

- [ ] Depends on: the owner adds `CI (1/2)`, `CI (2/2)` and `Mobile` as required
      checks in the "Protect main" ruleset and turns on auto-merge. No agent can do this.
- [ ] Files: `.github/workflows/test.yml`, `.github/workflows/mobile.yml`, `AGENTS.md`.
- [ ] One change: an agent told "merge it" arms auto-merge; GitHub merges when
      checks pass. `test.yml` stops claiming a merge queue that does not exist.
      `Mobile` reports success without building when a PR touches no Android file,
      so it can be required.
- [ ] Result: the owner still says "merge it" once and walks away. The PR lands
      about 11 minutes later or stays open with a red check that names its fault.
- [ ] Unit: none; this is configuration.
- [ ] Live: open a PR with a failing server test and arm auto-merge. Pass: it does
      not merge. Fix the test. Pass: it merges with no further action.
- [ ] Perf: metric is open-to-merge time. Baseline 1.1 min median. Fails if the
      median exceeds 20 min over the first 20 PRs.
- [ ] Review gate: changes how the owner merges, so it waits for the owner.

Why not the alternatives. A merge queue tests the merged result, which is
stronger, but needs runner capacity `tiny-ci` does not have: 29 of 125 failed jobs
already hit the 20 minute cap. Leaving it as is costs 32 red merges per 101 PRs.

### PR 2: `mobile: version and changelog are written at release`

- [ ] Depends on: nothing.
- [ ] Files: `scripts/check-merge-main.mjs`, `scripts/mobile-bump.ts`,
      `scripts/lib/mobile-bump.ts`, `.github/workflows/mobile-release-hub.yml`,
      `.github/workflows/play-aab.yml`, `mobile/android/version.properties`.
- [ ] One change: an Android PR adds a changeset file, as web PRs already do. The
      release workflow sets `VERSION_NAME`, `VERSION_CODE` and the changelog entry.
      The per-PR `VERSION_CODE` rule in `check-merge-main.mjs` is deleted.
- [ ] Result: two Android PRs open at once no longer need the same number.
- [ ] Unit: the bump script test gives the next code from the last released one.
- [ ] Live: two branches that each change one Kotlin file both pass
      `pnpm check:merge-main` and merge in either order; one release run yields one
      higher `VERSION_CODE`.
- [ ] Perf: `pnpm check:merge-main` wall time, baseline measured first, fails at +2 s.

### PR 3: `docs: the ADR index is generated`

- [ ] Depends on: nothing.
- [ ] Files: `docs/adr/README.md`, a new script under `scripts/`, `scripts/gates.mjs`.
- [ ] One change: the index table is produced from each ADR's title and status
      line. A gate fails when two ADR files share a number and names the next free one.
- [ ] Result: a new ADR is one new file. Prototype (`tools/proto-adr-index.mjs`):
      34 of 121 hand-kept rows match their file today, 4 ADRs are missing from the
      index, and numbers 0004, 0005 and 0006 are each used twice.
- [ ] Unit: the generator test on three fixture ADRs.
- [ ] Live: add an ADR file, run `pnpm verify:static`. Pass: the index shows it
      with no hand edit, and a second file with the same number fails the gate.
- [ ] Perf: `pnpm verify:static`, baseline 107 s warm, fails at +5 s.

### PR 4: `lint: a package imports only what its manifest declares`

- [ ] Depends on: nothing.
- [ ] Files: `scripts/lint/boundaries.ts`, `docs/reference/rules.md`, its lint test.
- [ ] One change: the hand-typed package denylist (which still names 4 deleted
      packages and let `computer-sdk` import `std` and `t3code`) is replaced by one
      rule: an import of a workspace package must appear in that package's own
      `package.json`.
- [ ] Result: a new package is covered the day it is created. Prototype
      (`tools/proto-pkg-allowlist.mjs`): 1,459 workspace imports, 0 undeclared (the one regex hit is text inside a prompt string), so
      the rule starts with no exception list.
- [ ] Unit: the lint test imports an undeclared package and expects the error text.
- [ ] Live: add `import "@tiny-agents/std"` to a file in `packages/computer-sdk`.
      Pass: `pnpm check` fails and names `package.json`.
- [ ] Perf: `pnpm check` wall time, baseline measured first, fails at +3 s.

### PR 5: `types: a schema equals its type, both ways`

- [ ] Depends on: nothing.
- [ ] Files: one new helper beside the shared wire types, the 40 files that annotate a schema as
      `z.ZodType<T>`, `scripts/lint/boundaries.ts`, `docs/reference/rules.md`.
- [ ] One change: `schemaFor<T>()(schema)` replaces the annotation. It fails to
      compile when the schema accepts less or more than `T`. A lint bans the old
      annotation.
- [ ] Result: adding a value to a union fails the typecheck at every schema that
      lists it. Prototype (`tools/proto-exact-schema.ts`, TypeScript 7.0.2): the
      old style compiles with a missing enum value; the helper rejects it.
- [ ] Unit: a type test with one narrower and one equal schema.
- [ ] Live: add an attachment format to `packages/agent/src/toolkits/attachments.ts`.
      Pass: `pnpm check` fails at `uploads.extraction.ts` and `uploads.service.ts`.
- [ ] Perf: typecheck wall time, baseline measured first, fails at +10%.
- [ ] Unproven: how many of the 40 sites fail the stricter check today. Each
      failure is either a latent bug or a type to correct, and the PR lists them.

### PR 6: `mobile: an unknown state is shown as unknown`

- [ ] Depends on: nothing.
- [ ] Files: `mobile/android/app/src/main/kotlin/groot/mobile/data/api/WireChat.kt`, the wire fixture folder under
      `mobile/android/app/src/test/resources/wire/`, the script that records it,
      one Kotlin test, `.github/workflows/mobile.yml`.
- [ ] One change: the recorder writes each wire enum's full value list beside the
      fixtures. A Kotlin test fails when a value has no case. `ToolStatus.of(...) ?: Done`
      becomes a visible "unknown" state. The Mobile workflow also runs when
      `apps/web/src/shared/api/**` changes.
- [ ] Result: a new server state fails the Android build instead of showing "Done".
      Evidence: a new tool status passed typecheck, lint, 17 gates and 5,149 tests,
      and 20 of 63 PRs that changed `shared/api` since 1 Dec did not touch `mobile/`.
- [ ] Unit: the Kotlin test above.
- [ ] Live: add a tool status on the server and record fixtures. Pass: the Mobile
      check is red and names the missing case.
- [ ] Perf: Mobile workflow duration, baseline measured first, fails at +2 min.
- [ ] Review gate: changes what the phone shows, so it waits for the owner.

### PR 7: `server: a status changes only through its machine`

- [ ] Depends on: nothing.
- [ ] Files: `apps/web/src/shared/machines/`, the stores that write a status
      column, `scripts/lint/boundaries.ts`, `docs/reference/rules.md`.
- [ ] One change: each machine gets `transition(db, id, to)`, which writes only
      when the row is still in a state that may move to `to`, and returns whether it
      did. A lint bans a raw update that sets a status column outside the machine.
- [ ] Result: read, await, then act on a stale row stops compiling into a write.
      Prototype (`tools/proto-status-writes.mjs`, a regex estimate): 30 status
      writes, 10 already guarded by start state, 20 not.
- [ ] Unit: for one machine, two interleaved transitions; exactly one lands.
- [ ] Live: stop a routine run while its step awaits. Pass: the run ends stopped.
- [ ] Perf: `pnpm test` wall time, baseline 77 to 99 s over three runs, fails above 120 s.
- [ ] Unproven: whether all 20 are real races. Tables without a machine
      (providers, push subscriptions) may need none.

### PR 8: `plugins: the core does not import a plugin`

- [ ] Depends on: nothing.
- [ ] Files: `tests/server/checks/plugin-shape.test.ts`,
      `tests/server/checks/feature-shape.test.ts`, `scripts/gates.mjs`,
      `scripts/lint/boundaries.ts`, `docs/reference/rules.md`.
- [ ] One change: the 31 core files that import a plugin today become a
      shrink-only list. A new core import of a plugin fails and names the slot to
      use. The plugin shape and generated host checks move into `pnpm verify:static`.
      The message at `feature-shape.test.ts:77`, which points at a location no file
      uses, is corrected.
- [ ] Result: the owner's "no core edits for a feature" is a failing check, and
      the list can only get shorter.
- [ ] Unit: the check's own test with one new offending import.
- [ ] Live: import a plugin door from `apps/web/src/server/app-root.ts`. Pass:
      `pnpm verify:static` fails and names the slot.
- [ ] Perf: `pnpm verify:static`, baseline 107 s warm, fails at +5 s.

Moving plugin tables, state and tests into each plugin folder (ADR 0124) is not
in this PR. It is a larger move and belongs to the plugin work already under way.

## Questions settled by prototype

| Question                                              | Result                                 | Decision                                                                             |
| ----------------------------------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------ |
| Do server tests fail from shared state between files? | 3 of 3 shuffled runs green, 77 to 99 s | Not the cause locally. CI failures are real-browser tests and the runner's time cap. |
| Would isolating every test file help?                 | 294 s against about 80 s, both green   | No. 3.7 times slower for no failure removed.                                         |
| Can the package rule start without exceptions?        | 0 of 1,459 imports undeclared          | Yes, PR 4.                                                                           |
| Can types catch a twice-declared enum?                | Helper rejects the narrower schema     | Yes, PR 5.                                                                           |
| Is the ADR index worth generating?                    | 34 of 121 rows match                   | Yes, PR 3.                                                                           |
| How common is an unguarded status write?              | 20 of 30, regex estimate               | PR 7.                                                                                |

## Left out, with the reason

- Performance gate. 29 fixes and no gate, but numeric budgets here were raised or
  refitted 9 times and then turned into warnings. A budget that gets raised guards
  nothing. Revisit with one metric the owner cares about.
- Docs that contradict code, the largest review class at 167 findings. The count
  stops on 8 Dec because the review bot stopped, not because the drift did. The
  fix is fewer copies of facts in prose, and which pages to keep is the owner's call.
- A speed-up of the real-browser tests (#890, #983). Runner capacity, not repo shape.
- File-size caps, a module reshuffle and a web/Android parity gate. Rounds #412,
  #494, #580 and #603 tested and rejected them; nothing measured here reverses that.
- More agent prose. ADR 0059 measured no gain from it.

## For the owner

1. Required checks and auto-merge (PR 1). You declined branch protection on
   26 Nov. The numbers since are 32 red merges in 101. Without it, PRs 2 to 8 still
   help, but the first two target metrics will not move.
2. Which docs pages you still want kept by hand.
3. cubic has completed 0 reviews since 9 Dec ("line limit reached" on 151 of 203
   PRs). Either raise its limit or remove it; today it reads as review that is not there.

## Evidence

`evidence/git-history.md`, `evidence/pr-reviews.md`, `evidence/structure.md`,
and the scripts in `tools/`. Each evidence file opens with its rerun commands.
