# Git history: what gets corrected, and why it keeps happening

Scope: `origin/main` at `b2313509` (1,499 commits, 1,259 without merges, 2026-10-17 to 2026-12-23).
**Measured** = counted by script. **Read** = I assigned it by hand after reading the subject, body, or changeset. **Inferred** = my interpretation.

## Rerun

```
S=the session scratch folder
python3 $S/tools/githist.py      # -> findings/commits.jsonl, findings/corrective.tsv (sha, date, tier, subject, files touched, lines changed, files)
python3 $S/tools/analyze.py      # -> every table below, on stdout (saved copy: findings/analysis.txt)
```

- `tools/githist.py` flags by regex. Tier A: the subject says it corrects something (248 commits). Tier B/C: only the body does (94). 81 commits are skipped (version packages, groot syncs, demo film, site, wip).
- `tools/labels.py` holds the hand labels: class -> SHAs, the 26 tier-A false positives, the "prevention" commits (added a check), and the "main was red" list. Edit it and rerun to change any count.
- Curated list with class letters: `findings/corrective-curated.tsv`.
- The curated corrective set is **429 commits**: tier A minus false positives, plus every hand-labelled commit that the regex missed. 393 of them carry at least one class (411 are labelled when performance-only commits are included); 36 stay unclassed.

Limits:

- A commit can sit in several classes, so class counts do not add up to 429.
- Counts are **lower bounds**. In a random sample of 40 commits outside the set, about 4 hid a real fix in the body (read), so roughly 75 of 750 are missed (inferred). Many commits are squashes that fix 5 to 15 things and count once per class.
- Git does not record CI results. "Main was red" comes only from commits that say so.

## Is it trending down? No

| ISO week | non-merge | excl. bots, syncs, film | corrective | ratio | ratio, regex only |
| -------- | --------- | ----------------------- | ---------- | ----- | ----------------- |
| 2026-W42 | 33        | 28                      | 12         | 43%   | 43%               |
| 2026-W43 | 82        | 82                      | 31         | 38%   | 35%               |
| 2026-W44 | 89        | 77                      | 29         | 38%   | 13%               |
| 2026-W45 | 194       | 169                     | 60         | 36%   | 25%               |
| 2026-W46 | 78        | 63                      | 15         | 24%   | 13%               |
| 2026-W47 | 253       | 246                     | 56         | 23%   | 13%               |
| 2026-W48 | 143       | 140                     | 58         | 41%   | 12%               |
| 2026-W49 | 93        | 88                      | 41         | 47%   | 24%               |
| 2026-W50 | 129       | 124                     | 57         | 46%   | 15%               |
| 2026-W51 | 100       | 98                      | 45         | 46%   | 33%               |
| 2026-W52 | 65        | 63                      | 24         | 38%   | 41%               |

Measured. W42 and W52 are partial weeks. The low weeks (W46, W47) are the rewrite and the Code workspace build, when many small feature commits diluted the ratio. From W48, after the `/correct` pass (#580, #630, 27 and 28 Nov), the ratio is 38 to 47%, not lower. Inferred: each check stopped its own exact mistake, and the work moved to new surfaces.

Share of corrective commits that touch only tests, CI, scripts, docs or skills (measured): 22% to 14 Nov, 17% in the second half of Nov, **34% in December**. A third of repair work now goes to the safety net itself.

## Mistake classes, ranked by count

Counts measured from hand labels (read). "Still happening" = commits after the newest relevant check, prevention commits left out.

### 1. Flaky, slow or order-dependent tests: 55 (23 Oct to 23 Dec)

- `21b45096` CI red on main and every PR: a fixture dated 1 Nov became the past. `5834ce62` same mistake next commit, client side.
- `067e9dc5` Base UI exit animation flaked three pinned tests; #586, #587 and #588 had each patched one test with a wait first.
- `0d076709` real cause of the timeouts was work, not flakiness: 600k hash rounds per sign-in, 19 SSH round trips, Nagle, 0.5 s sleep.
- `1d8b5e3c`, `5a711bfb`, `5470677c` state left by one test file breaks a later one in the same worker.
- `e88a73fb` (23 Dec) three more causes of red CI: import order, a 5 s timer left behind, an open stream.
- Where: tests/server/app, tests/client, tests/server/checks.
- Sub-causes: timeouts under load 13, state leaking between files 13, async UI read too early 10, fixed dates 7.
- Enforcers: FIXED_NOW (7 Nov), file-isolation guard (20 Nov) 32 after, `check:test-slack` (29 Nov) 24 after, R29 and R30 (8 Dec). **Fixed dates are nearly solved** (2 after FIXED_NOW, last 19 Dec: a retry deadline read the frozen clock, `624c0bda`). Shared state is not: 8 after the guard. The guard itself was wrong once (`0534477d`) and blamed innocent files.
- Inferred cause: tests share a worker, database and process for speed, so isolation is a discipline and a detector, not a property. Raising a timeout is still the shortest path: `a6804775`, `a58f6bd5`, `cdc74ab7` raised e2e timeouts after the slack gate, which does not cover e2e.

### 2. Security guard missing, optional or bypassed: 44 (20 Oct to 23 Dec)

- SSRF, 11 commits: `5bc76f2e`, `2677cc6f`, `c341801d`, `787fb8a4`, `4e526b18`, `55f2c4ad` ("shipped an SSRF hole six times").
- Guest reaches the owner's data or controls, 14: `4bd27ac3` a removed guest's token read as the owner, `09c9d2c2` uploads and activity, `493c8d9e` mentions, `1dcf0d74` routine, task and code tools, `88865ab5` guest words saved as owner memory.
- Step-up missing or misreported, 8: `e017985c`, `a0a82688` (same sign-out bug again a day later), `a868d035`, `aa491b10`, `e88ecdd6`.
- An optional input silently off: `2270c838` (the 150-tool cap was skipped by the second engine).
- Where: packages/agent/src, apps/web/src/server/api/{people,vault,bots}, tests/server/routes.
- Enforcers: GUEST_ACCESS (7 Nov) 14 after; ROUTE_ACCESS/R20 (27 Nov) **0 step-up fixes after**; R28 (8 Dec) 1 after, a browser-tab gap the lint does not see. **This class was closed by structure** once each path had one door.
- Inferred cause: GUEST_ACCESS guards HTTP routes only. Every later guest leak came in by another door: bot tools, mentions, memory capture, streams.

### 3. Tests, goldens, wire fixtures and journeys left behind by a product change: 44 (18 Oct to 17 Dec)

- `879de1db` 11 stale journeys; `5a711bfb` 11 more; `48b4bf3c`, `b9e0ad8c`, `4ed08e43`, `98262274` the same repair on 6 Dec.
- `3b2f1e46` routines golden failed "on every Tests run" since #808 and #815.
- `f21e32b0`, `021fbf78`, `f16bc5f3` golden, e2e and Android fixtures repaired after main was red.
- `57748646` wire test failed on main because two branches each changed the shape.
- Sub-groups: e2e specs and journeys 23, Android wire fixtures 8, golden traces 7.
- Enforcers: journey-routes test (13 Nov) 38 after, wire-fixtures test (29 Nov) 30 after, e2e in CI (6 Dec) 23 after. W50 is the peak (16).
- Inferred cause: this class was **moved from silent to loud, not removed**. One visible change has to be restated in up to six places (web test, e2e spec, verify journey and its ARIA baseline, golden trace, Android fixture, Kotlin `IGNORED` list), and an agent that opens one file sees one of them. Required checks are only `CI (1/2)` and `CI (2/2)` (rules.md), so the Android job can be red and still merge.

### 4. Layout, phone width, focus and accessibility: 43 (18 Oct to 22 Dec)

- `40a80920` then `e017985c` then `6ed0fa43`: the same li-in-li breadcrumb bug, fixed for good only by one component.
- `dba673b7`, `60e2f5f0`, `2efb91b1`, `a9cc44df` (two menu buttons), `4f858ae8` (a shell change pushed the reply box off screen).
- Post-gate: `94ebba10` hover grows a card and the card moves away, `130b5428`, `eae5cc59`, `0701bc05`.
- Enforcers: `check:layout` (29 Nov) 13 after, Outtrue lint (15 Dec) 6 after. The commit that added the scan counted 28 of 176 corrective commits in this class.
- Inferred: what the scan measures (overflow, clipping, unnamed control) has mostly stopped. What is left is motion, alignment and scroll behavior.

### 5. Client shows stale, half-loaded or lost state: 32 (18 Oct to 19 Dec)

- Bot list races: `bbf5163d`, `e21c1a22`, `85e45a96` (the fix to the fix), then one helper in `f592fc32`.
- Loading read as an answer: `59c89210` (web) and `a6b0a281` (Android) treated an unknown viewer as the owner; `a9cc44df`, `ffa76c4e`, `624c0bda` the same shape later.
- A pick or draft wiped by an effect or remount: `348d17fd`, `4db460ff`, `7486d414`, `162f3a05` then `6821d9ee`.
- A write that tells nobody: `9b53aceb`, `e32c501d`, `9397fd39`, `f75737a3`, all 16 Dec.
- Where: ChatPane.tsx, store/bots.ts, AppShell.tsx.
- Enforcers: R15 (20 Nov) 19 after, Resource states and R23 (28 Nov) 15 after. R15 needed widening within a week (`fd4958b2`).
- Inferred: the lints govern how data is read. Nothing governs that a write announces itself or that a component keyed on a new array keeps user input.

### 6. Android drifts from the server or web, or does not build: 32 (15 Nov to 22 Dec)

- Shape: `57748646`, `f21e32b0`, `f16bc5f3`. Words: `b9e552af`, `d64c76d8`, `b47e3ac7`.
- Did not compile on main: `89eb8653`, `4f6dceaf` (`HIDE_GRACE_MS` undeclared), `d7ecc024` (merged with its check red; every release since 0.33.12 failed).
- Version bump bookkeeping: `47c09496`, `de0b8a6d`, `8ab14035`, `45896b23`, `0417f52b`.
- Enforcers: `check:merge-main` (22 Nov) 25 after, wire fixtures (29 Nov) 20 after, words fixtures (22 Dec) too new to judge.
- Inferred cause: a hand-written second client. Checks report drift; nothing generates the Kotlin side. `version.properties` appears in 103 commits.

### 7. CI, release and runner breakage: 30 (1 Nov to 20 Dec)

- Release dead from 18 Oct to 2 Nov, found one layer at a time: `4b123a30`, `75f1c832`, `8210b073`, `aa0ce2fb`.
- Runner moves: instabox `bb38a699` (1 Nov), GitHub `71684f1e` (3 Dec), tiny-ci `a0b35f90` (7 Dec), then `4f6dceaf`, `1ddababf`, `a956122c`, `b032cc4c` to survive it.
- Time budgets raised or refitted 9 times, 4 of them on 13 Dec (`af76c4f0`, `07e84531`, `e3e3f845`, `f697ed85`), until `91ff2d93` made a budget a warning. **0 after.** The check was the bug.

### 8. Performance: work paid for at boot, per request or per item: 29 (21 Oct to 15 Dec)

- Loaded up front: `784173af` first page was 4.8 MB uncompressed, `66ec4aee`, `cff6720b`, `0e531262`, `aa78145f`, `cd24d2d0` (idle memory 264 to 192 MB). All 8 in one sweep, 3 to 4 Dec.
- Tokens on every request, 6: `1ee7dc6c`, `1356b41e`, `b71a5eac`, `08a37849`.
- Streams: `9b9184ac` then `10b1d132` (six connections per host, fixed twice), `4dfafbd8` unbounded buffer, `6821d9ee` a glow that streamed 28 Mbit/s.
- Enforcer: **none**. I found no gate on bundle size, image size, idle memory or prompt tokens in `package.json`, `scripts/` or the Vite config. No commit message mentions an N+1 or slow query (measured, `git log --grep`).

### 9. Server races, state checked, awaited, then written: 28 (19 Oct to 22 Dec)

- `341678a2` three races, `e511da53` five, `0a1d129d` **ten more** found by model checking on 22 Dec.
- Routines alone: `370c0c9f`, `57cbb86c`, `29eb25ab` on one day. Checkpoints: `b2c119da`, then made a type in `9a32af23`.
- Where: apps/web/src/server/api/{routines,bots,code,t3code}, packages/jobs.
- Enforcers: state-machine guards (9 Nov) 18 after, R19 (27 Nov) 13 after. R19 sees only read, await, _insert into the same table_. The later bugs are read, await, _update or act_.
- Inferred: highest value target for a structural fix. `SendLock` (`9a32af23`, a token only the lock can make, so the wrong call does not typecheck) is the shape to copy. It proves little by itself: it was deleted with the Code stack a week later.

### 10. Works in dev, fails in the bundle, image, proxy or cookie policy: 25 (18 Oct to 22 Dec)

- `8ba49881` production boot crashed on a call shape only production uses.
- `60b62b9c` and, eight weeks later, `9b3ff432`: OAuth callback refused because the cookie is SameSite=Strict. Same bug twice.
- `dcce04e9` quoted env, then `890d3e5e` for every value. `5ffac48c` answered 502; `a41a5757` undid it the same day because Cloudflare hides 502.
- `6227667e` browser_run missing from the bundle, 10 days after the smoke test; `4a24afbd`, `5c8e9b08`.
- Enforcer: production smoke (29 Nov) 7 after. It boots the bundle but has no proxy, no cross-site redirect and few features on.

### 11. An error swallowed, mislabelled or reported as success: 24 (19 Oct to 22 Dec)

- `db1c8aa2` delays dropped silently, `7f3acd60` a refused override shown as "not a git repository", `b7fec7aa` a transport error shown as a refused token.
- `bc84c3d9` a stopped reply saved as the result, `30667e8d` a failure before the first word told nobody, `53b3abd1`, `da16c351`.
- Enforcer: R17 (22 Nov) 15 after. R17 sees a catch that drops an error. The later ones report the wrong thing.

### 12. One of several code paths skips a step, or a copy drifted: 23 (19 Oct to 22 Dec)

- `31d338d3` and `28cc58f7` config reconcile missing on some submit paths; `be57734b` memory edit bypassed the ledger; `02963ddb` one of four archive paths skipped the index row.
- `58abebd7` "Always allow" saved the wrapper's name, and `58859a36` the same bug one wrapper later.
- `6ca8b3d2`, `aa491b10`, `e1a86413` fixed or present in one engine, missing in the other. `a9be79c4` switch and Resume differ.
- `494986a2` says it outright: "fix the bugs their duplication hid".
- Enforcer: `check:duplicates` (28 Nov) 10 after. It compares function bodies, not two sequences meant to do the same thing.

### 13. React Doctor findings cleaned in a second commit: 21 (29 Oct to 2 Dec)

- `11cde535`, `c84f9cab` (69 errors), `f54218c9`, `89da62cf`, `348d17fd`. 13 of 21 in W47. **Stopped**: 3 after `88e7c6c1` turned five rules off, none since 2 Dec.

### 14. Assumption about an outside model or API, never checked live: 20 (18 Oct to 23 Dec)

- Vision `58bf1ba4`, `1d6353a8`. Auto-review classifier routing took four tries: `9a2224ec`, `62b92593`, `2cb4ea8e`, `28c46cd1`.
- Strict providers this week: `80c33829`, `678d66b9`, `8b66c2d1` (temperature refused), `d35cd2aa` (push urgency refused).
- Enforcer: **none**. 4 of 20 are in the last three days.

### 15. A check that did not run, or could be passed around: 17 (7 Nov to 17 Dec)

- `067e9dc5` a boilerplate sync dropped 13 gates from CI for two days, main went red "with every PR green". `0b64175b` the changeset gate passed every branch.
- `4f7bda04` secret scan skipped when the tool was missing. `259a5522` doc-refs read 6 docs, not 231. `14d480eb` ratchet passed at the same count. `4f6dceaf` a killed `tsc` read as "no errors".

### 16. A merge, sync or redesign silently undid earlier work: 15 (13 Nov to 15 Dec)

- `cb891089` reverted `37f6cad9`; re-landed in `170b0d09` the same day.
- Avatars: `308320f9` removed DiceBear, `5a7bb029` restored it with ADR 0043, `49dde090` (redesign) removed it again against that ADR, `67abad90` restored it.
- `ec67cfbb` two branches green alone, main did not typecheck together. `9d9989a3` a restyle dropped the sidebar glow.
- Enforcer: `check:merge-main` (22 Nov) 12 after. It sees text conflicts only.

### 17. Docs, skills and agent text went stale: 15 (18 Oct to 22 Dec)

- `1bcf2feb`, `26cb5c49`, `011cde4a`, `259a5522` (recipes that taught shapes the lints reject), `a6f5c228` (24 dead ADRs). Enforcer: `check:doc-refs` (7 Nov) 8 after; it checks that names exist, not that claims are true.

### 18. Dates and time zones: 14 (23 Oct to 19 Dec)

- `ba068e89`, `bbf5163d` (Today landed in Upcoming), `2efb91b1` (1970), `5dba7270`, then R32 (15 Dec). The move to dayjs needed a fix the same day because its plugin imports lacked `.js` (`4a24afbd`).

### 19. A parent is deleted and its children live on: 12 (18 Oct to 22 Dec)

- `2cb97fff`, `5c79f992`, `991ff109`, `6ad903eb` ("recurred eight times"), `c0aacfb7`, `e22dc9c5`.
- Enforcers: BOT_RESOURCES (7 Nov) 8 after, thread rows (8 Dec) 3 after. The tables cover rows with a parent column. `e22dc9c5` was a running process and `c0aacfb7` a task made by another plugin.

## Changed back and forth (read)

| Subject                 | Sequence                                                                                                                                            |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1Password               | `378198ea` Connect removed 14 Nov; `8fb61950` back 20 Nov; `8e324738` fixed; `30aad6bb` removed again 27 Nov for service accounts; `b7fec7aa` fixed |
| Avatars                 | `0c1570a6`, `308320f9`, `5a7bb029`, `49dde090`, `67abad90`                                                                                          |
| Code workspace          | first built 3 Nov; rebuilt 22 Nov (`7c344365`); app removed 14 Dec (`8d03cd30`); coding stack deleted 15 Dec (`d46b2002`)                           |
| Coding engines          | Shelley in 3 Nov, out 30 Nov (`6cf0805d`); Claude plan in 2 Nov, out 15 Dec; Amp in 12 Dec, out 15 Dec (`ae397f53`)                                 |
| Step-up prompts         | added `a31a0f8f`, `a868d035`, `aa491b10`, `e88ecdd6`; cut back `2df6eaa8`, `d0b1f2c9`, `2cd586b9`                                                   |
| Live browser card       | `162f3a05` stop remounting, `6821d9ee` stop remounting again                                                                                        |
| Live view auto-open     | `c45a691d` opens once per run, `ea578613` once per chat, `a27e20ec` never                                                                           |
| CI runners              | instabox, GitHub-hosted, tiny-ci, with one Android job back on instabox (`f2e0ccdb`)                                                                |
| Upstream failure status | `5ffac48c` 502, `a41a5757` 424, same day                                                                                                            |
| Doctor-driven, one day  | `f38ce401`, `d87bb2df`, `106262e7`: one helper moved three times on 1 Dec                                                                           |

## Every class by week (measured)

| class                                    | W42 | W43 | W44 | W45 | W46 | W47 | W48 | W49 | W50 | W51 | W52 |
| ---------------------------------------- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A stale tests, goldens, fixtures and jou | 1   | 2   | 1   | 1   | 2   | 6   | 1   | 7   | 16  | 7   | 0   |
| B flaky, slow or order-dependent tests   | 0   | 1   | 4   | 7   | 2   | 5   | 9   | 8   | 6   | 9   | 4   |
| C server races: state checked, awaited,  | 0   | 2   | 2   | 3   | 4   | 0   | 4   | 8   | 3   | 1   | 1   |
| D client shows stale, half-loaded or los | 3   | 1   | 0   | 2   | 2   | 6   | 4   | 4   | 3   | 7   | 0   |
| E one of several code paths skips a step | 0   | 2   | 0   | 2   | 0   | 4   | 5   | 1   | 1   | 4   | 4   |
| F Android drifts from the server or web, | 0   | 0   | 0   | 0   | 2   | 7   | 3   | 0   | 10  | 6   | 4   |
| G works in dev, fails in the production  | 4   | 4   | 3   | 1   | 0   | 0   | 6   | 0   | 5   | 1   | 1   |
| H assumption about an outside model or A | 1   | 2   | 2   | 6   | 0   | 2   | 2   | 0   | 1   | 0   | 4   |
| I CI, release and runner breakage        | 0   | 0   | 1   | 7   | 0   | 1   | 2   | 1   | 14  | 4   | 0   |
| J a check that did not run, or could be  | 0   | 0   | 0   | 5   | 1   | 2   | 4   | 2   | 2   | 1   | 0   |
| K security guard missing, optional or by | 0   | 1   | 0   | 10  | 2   | 4   | 12  | 10  | 4   | 0   | 1   |
| L a parent is deleted and its children l | 1   | 0   | 1   | 5   | 0   | 0   | 0   | 1   | 2   | 1   | 1   |
| M layout, phone width, focus and accessi | 1   | 8   | 7   | 4   | 3   | 1   | 6   | 1   | 0   | 11  | 1   |
| N docs, skills and agent text went stale | 1   | 0   | 1   | 4   | 1   | 2   | 0   | 1   | 2   | 2   | 1   |
| O performance: work paid for at boot, on | 0   | 1   | 2   | 1   | 0   | 6   | 4   | 11  | 2   | 2   | 0   |
| P an error is swallowed, mislabelled or  | 0   | 1   | 3   | 1   | 0   | 3   | 5   | 1   | 4   | 2   | 4   |
| Q a merge, sync, revert or redesign sile | 0   | 0   | 0   | 0   | 1   | 2   | 5   | 0   | 4   | 3   | 0   |
| R React Doctor findings cleaned up in a  | 0   | 0   | 3   | 3   | 1   | 13  | 0   | 1   | 0   | 0   | 0   |
| S dates: wall clock, time zone or fixed- | 0   | 2   | 3   | 2   | 0   | 0   | 0   | 1   | 1   | 5   | 0   |

## Class table as printed by the script (measured)

"After" leaves out prevention commits.

| class                                                                         | n   | of which prevention | first      | last       | commits after each enforcer                                                                                             | top areas                                                                                                                                      |
| ----------------------------------------------------------------------------- | --- | ------------------- | ---------- | ---------- | ----------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| B flaky, slow or order-dependent tests                                        | 55  | 8                   | 2026-10-23 | 2026-12-23 | file-isolation guard (11-20): 32 after; check:test-slack (11-29): 24 after                                              | tests/server/app 22, tests/client/pages 14, tests/client 14, tests/client/components 14, tests/server/checks 13                                |
| A stale tests, goldens, fixtures and journeys left behind by a product change | 44  | 1                   | 2026-10-18 | 2026-12-17 | verify-journey-routes test (11-13): 38 after; e2e runs in CI (12-06): 23 after; wire-fixtures.test.ts (11-29): 30 after | .agents/skills/verify-tiny-agents 11, tests/e2e 10, mobile/android 8, tests/client/pages 7, tests/server/golden 7                              |
| K security guard missing, optional or bypassed                                | 44  | 3                   | 2026-10-20 | 2026-12-23 | R20 access tier (11-28): 14 after; R28 outbound (12-08): 4 after                                                        | tests/server/routes 22, tests/server/app 17, docs/features 15, packages/agent/src 15, tests/server/api 14                                      |
| M layout, phone width, focus and accessibility                                | 43  | 1                   | 2026-10-18 | 2026-12-22 | check:layout (11-29): 13 after; Outtrue lint (12-15): 6 after                                                           | apps/web/src/client/components 33, apps/web/src/client/pages 22, tests/client/components 18, packages/shell/src 9, tests/client/pages 9        |
| D client shows stale, half-loaded or lost state                               | 32  | 3                   | 2026-10-18 | 2026-12-19 | R15 (11-20): 19 after; Resource states, R23 (11-28): 15 after                                                           | apps/web/src/client/pages 17, apps/web/src/client/components 15, tests/client/pages 14, apps/web/src/client/lib 13, tests/client/components 12 |
| F Android drifts from the server or web, or does not build                    | 32  | 4                   | 2026-11-15 | 2026-12-22 | check:merge-main VERSION_CODE (11-22): 25 after; wire-fixtures.test.ts (11-29): 20 after                                | mobile/android 23, mobile/AGENTS.md 8, AGENTS.md 4, tests/server/checks 4, tests/server/mobile 4                                               |
| I CI, release and runner breakage                                             | 30  | 0                   | 2026-11-01 | 2026-12-20 | one gate list (11-07): 24 after                                                                                         | scripts/ci-budget.mjs 12, .github/workflows 11, tests/server/checks 5, .github/actions 5, docs/guides 4                                        |
| O performance: work paid for at boot, on every request or per item            | 29  | 2                   | 2026-10-21 | 2026-12-15 | none                                                                                                                    | tests/server/app 13, packages/agent/src 11, apps/web/src/server/api/bots 9, docs/features 6, apps/web 6                                        |
| C server races: state checked, awaited, then written                          | 28  | 2                   | 2026-10-19 | 2026-12-22 | state-machine guards (11-09): 18 after; R19 (11-27): 13 after                                                           | tests/server/api 18, apps/web 15, tests/server/routes 11, tests/server/app 10, apps/web/src/server/api/routines 10                             |
| G works in dev, fails in the production bundle, image, proxy or cookie policy | 25  | 2                   | 2026-10-18 | 2026-12-22 | prod-smoke (11-29): 7 after                                                                                             | tests/server/app 9, apps/web 7, apps/web/src/server/api/bots 6, tests/server/routes 5, packages/agent/src 4                                    |
| P an error is swallowed, mislabelled or reported as success                   | 24  | 2                   | 2026-10-19 | 2026-12-22 | R17 (11-22): 15 after                                                                                                   | tests/server/api 8, apps/web 8, tests/server/code 8, tests/server/routes 7, apps/web/src/client/pages 7                                        |
| E one of several code paths skips a step (duplicate path or copy drifted)     | 23  | 0                   | 2026-10-19 | 2026-12-22 | check:duplicates (11-28): 10 after                                                                                      | apps/web/src/server/api/bots 11, tests/server/api 10, tests/server/routes 9, apps/web/src/client/components 9, tests/server/app 7              |
| R React Doctor findings cleaned up in a commit after the feature              | 21  | 0                   | 2026-10-29 | 2026-12-02 | five rules off (11-20): 3 after                                                                                         | apps/web/src/client/pages 12, apps/web/src/client/components 5, apps/web/src/client/lib 4, tests/client/pages 4, packages/agent/src 3          |
| H assumption about an outside model or API that was never checked live        | 20  | 0                   | 2026-10-18 | 2026-12-23 | none                                                                                                                    | tests/server/app 13, packages/agent/src 12, docs/features 10, .env.example 5, apps/web/src/server/api/bots 4                                   |
| J a check that did not run, or could be passed around                         | 17  | 9                   | 2026-11-07 | 2026-12-17 | check:coverage / rule table (11-07): 7 after                                                                            | tests/server/checks 13, docs/guides 8, AGENTS.md 7, scripts/lint 6, scripts/gates.mjs 5                                                        |
| N docs, skills and agent text went stale                                      | 15  | 3                   | 2026-10-18 | 2026-12-22 | check:doc-refs (11-07): 8 after; wider doc-refs scan (12-06): 5 after                                                   | docs/features 8, docs/guides 6, tests/server/checks 5, docs/README.md 4, docs/quick-start.md 3                                                 |
| Q a merge, sync, revert or redesign silently undid earlier work               | 15  | 1                   | 2026-11-13 | 2026-12-15 | check:merge-main (11-22): 12 after                                                                                      | apps/web/src/client/components 7, tests/client/components 6, tests/client/pages 5, apps/web/src/client/pages 3, mobile/android 3               |
| S dates: wall clock, time zone or fixed-date fixtures                         | 14  | 3                   | 2026-10-23 | 2026-12-19 | FIXED_NOW freeze (11-07): 5 after; R32 (12-15): 3 after                                                                 | apps/web/src/client/pages 5, apps/web/src/client/lib 5, tests/server/api 5, tests/server/app 4, apps/web/src/client/components 3               |
| L a parent is deleted and its children live on                                | 12  | 1                   | 2026-10-18 | 2026-12-22 | BOT_RESOURCES (11-07): 8 after; thread rows test (12-08): 3 after                                                       | apps/web/src/server/api/bots 11, tests/server/routes 6, tests/server/api 6, tests/server/app 4, apps/web 4                                     |

### Sub-groups (measured)

| sub-group                                      | n   | of which prevention | first      | last       | commits after each enforcer                                                   | top areas                                                                                                                                 |
| ---------------------------------------------- | --- | ------------------- | ---------- | ---------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| K1 SSRF / outbound request not guarded         | 11  | 1                   | 2026-10-20 | 2026-12-23 | R28 (12-08): 1 after                                                          | tests/server/app 6, tests/server/routes 6, docs/features 5, apps/web 4, packages/agent/src 4                                              |
| K2 guest reaches owner data or control         | 14  | 0                   | 2026-11-07 | 2026-12-06 | GUEST_ACCESS table (11-07): 14 after; viewer required (11-27): 3 after        | tests/server/routes 8, tests/server/api 7, apps/web/src/server/api/people 7, apps/web/src/server/api/bots 6, packages/agent/src 5         |
| K3 step-up missing or misreported              | 8   | 1                   | 2026-11-06 | 2026-11-27 | SESSION_INVALID / R9 (11-07): 4 after; R20 access tier (11-27): 0 after       | tests/server/routes 7, apps/web/src/server/api/vault 6, docs/features 4, apps/web/src/client/pages 3, .agents/skills/verify-tiny-agents 3 |
| B1 fixed dates                                 | 7   | 2                   | 2026-10-23 | 2026-12-19 | FIXED_NOW freeze (11-07): 2 after; R30 (12-08): 1 after                       | tests/server/api 4, tests/server/app 2, tests/server/routes 2, .agents/skills/verify-tiny-agents 2, apps/web/src/server/api/bots 1        |
| B2 timeouts under load, raised or cut          | 13  | 1                   | 2026-11-01 | 2026-12-19 | check:test-slack (11-29): 8 after                                             | tests/server/app 4, packages/sandbox/src 3, tests/client/lib 3, tests/client/components 3, tests/e2e 3                                    |
| B3 state leaking between test files            | 13  | 3                   | 2026-10-23 | 2026-12-23 | file-isolation guard (11-20): 8 after                                         | tests/server/app 8, tests/client 7, tests/server/checks 7, tests/server/fixtures 6, docs/guides 5                                         |
| B4 popup, animation or async UI read too early | 10  | 1                   | 2026-11-01 | 2026-12-16 | R29 (12-08): 3 after                                                          | tests/client/components 6, tests/client/pages 6, apps/web/src/client/components 4, tests/server/app 3, apps/web/src/client/pages 3        |
| A1 Android wire fixtures or endpoints          | 8   | 0                   | 2026-12-08 | 2026-12-17 | wire-fixtures.test.ts (11-29): 8 after                                        | mobile/android 8, packages/browser-sdk/src 1, tests/client/components 1, apps/web/src/client/components 1, tests/server/app 1             |
| A2 golden traces re-recorded late              | 7   | 0                   | 2026-11-17 | 2026-12-14 | golden traces (11-14): 7 after                                                | tests/server/golden 7, .github/workflows 1, mobile/android 1                                                                              |
| A3 e2e specs and verify journeys               | 23  | 1                   | 2026-10-18 | 2026-12-15 | verify-journey-routes test (11-13): 19 after; e2e runs in CI (12-06): 8 after | .agents/skills/verify-tiny-agents 11, tests/e2e 10, tests/client/pages 5, apps/web/src/client/pages 4, apps/web 3                         |
| O1 heavy library or page loaded up front       | 8   | 0                   | 2026-12-03 | 2026-12-04 | none                                                                          | packages/sandbox/src 3, Dockerfile 3, tests/server/fixtures 2, scripts/lib 2, scripts/build.mjs 2                                         |
| O2 tokens sent to the model on every request   | 6   | 0                   | 2026-11-17 | 2026-12-15 | none                                                                          | tests/server/app 6, packages/agent/src 6, apps/web/src/server/api/bots 4, docs/features 3, apps/web 3                                     |
| O3 live streams: connections, buffers, repaint | 4   | 0                   | 2026-11-16 | 2026-12-08 | none                                                                          | apps/web/src/client/lib 3, tests/client/lib 2, apps/web/src/server/api/bots 2, docs/features 1, tests/server/api 1                        |
| I1 CI time budget raised or refitted           | 9   | 0                   | 2026-11-23 | 2026-12-17 | budget is a warning (12-17): 0 after                                          | scripts/ci-budget.mjs 9, tests/server/checks 3, apps/web/src/client/pages 1, scripts/gates.mjs 1, .github/workflows 1                     |

## Hotspots (measured)

Counts follow renames. Lockfile, changelogs, version files, changesets, ADRs, migrations and baselines are left out. "Share" = corrective out of all commits on the file.

### Top 30 files

| file                                                | corrective | all commits | lines now | share |
| --------------------------------------------------- | ---------- | ----------- | --------- | ----- |
| apps/web/src/client/components/ChatPane.tsx         | 28         | 86          | 443       | 33%   |
| AGENTS.md                                           | 27         | 52          | 33        | 52%   |
| apps/web/src/client/components/shell/AppShell.tsx   | 19         | 56          | 339       | 34%   |
| apps/web/src/client/store/bots.ts                   | 18         | 46          | 362       | 39%   |
| apps/web/src/server/api/bots/bots.service.ts        | 18         | 66          | 205       | 27%   |
| scripts/lint/boundaries.ts                          | 18         | 60          | 777       | 30%   |
| scripts/ci-budget.mjs                               | 18         | 22          | 83        | 82%   |
| docs/reference/rules.md                             | 18         | 52          | 122       | 35%   |
| apps/web/src/server/api/bots/bots.runtime.ts        | 17         | 84          | 216       | 20%   |
| docs/features/code.md                               | 17         | 121         | 169       | 14%   |
| scripts/lint/repo-plugin.mjs                        | 16         | 30          | 1068      | 53%   |
| tests/server/code/projects/projects.routes.test.ts  | 16         | 57          | deleted   | 28%   |
| tests/server/routes/vault.routes.test.ts            | 15         | 30          | 1000      | 50%   |
| .env.example                                        | 15         | 55          | 182       | 27%   |
| docs/guides/testing.md                              | 15         | 30          | deleted   | 50%   |
| scripts/gates.mjs                                   | 15         | 28          | 245       | 54%   |
| tests/server/checks/lint-boundaries.test.ts         | 15         | 48          | 1153      | 31%   |
| tests/server/routes/bots.routes.test.ts             | 14         | 46          | 1204      | 30%   |
| apps/web/src/client/components/ChatMessageView.tsx  | 14         | 52          | 89        | 27%   |
| apps/web/src/client/components/shell/AppSidebar.tsx | 14         | 49          | 216       | 29%   |
| apps/web/src/client/components/ChatComposer.tsx     | 14         | 48          | 686       | 29%   |
| apps/web/src/server/entry.node.ts                   | 14         | 62          | 392       | 23%   |
| docs/guides/development.md                          | 14         | 26          | deleted   | 54%   |
| packages/agent/src/runtime.ts                       | 13         | 79          | 681       | 16%   |
| tests/server/routes/connections.routes.test.ts      | 13         | 34          | 1412      | 38%   |
| packages/browser-sdk/src/local.ts                   | 13         | 38          | 172       | 34%   |
| apps/web/src/core-plugins/tasks/web/Tasks.tsx       | 13         | 43          | 658       | 30%   |
| .github/workflows/test.yml                          | 13         | 30          | 155       | 43%   |
| apps/web/src/server/api/bots/bots.routes.ts         | 13         | 56          | 309       | 23%   |
| docs/refactor/README.md                             | 13         | 15          | deleted   | 87%   |

### Top 30 product and tooling files that still exist

| file                                                              | corrective | all commits | lines now | share |
| ----------------------------------------------------------------- | ---------- | ----------- | --------- | ----- |
| apps/web/src/client/components/ChatPane.tsx                       | 28         | 86          | 443       | 33%   |
| apps/web/src/client/components/shell/AppShell.tsx                 | 19         | 56          | 339       | 34%   |
| apps/web/src/client/store/bots.ts                                 | 18         | 46          | 362       | 39%   |
| apps/web/src/server/api/bots/bots.service.ts                      | 18         | 66          | 205       | 27%   |
| scripts/lint/boundaries.ts                                        | 18         | 60          | 777       | 30%   |
| scripts/ci-budget.mjs                                             | 18         | 22          | 83        | 82%   |
| apps/web/src/server/api/bots/bots.runtime.ts                      | 17         | 84          | 216       | 20%   |
| scripts/lint/repo-plugin.mjs                                      | 16         | 30          | 1068      | 53%   |
| scripts/gates.mjs                                                 | 15         | 28          | 245       | 54%   |
| apps/web/src/client/components/ChatMessageView.tsx                | 14         | 52          | 89        | 27%   |
| apps/web/src/client/components/shell/AppSidebar.tsx               | 14         | 49          | 216       | 29%   |
| apps/web/src/client/components/ChatComposer.tsx                   | 14         | 48          | 686       | 29%   |
| apps/web/src/server/entry.node.ts                                 | 14         | 62          | 392       | 23%   |
| packages/agent/src/runtime.ts                                     | 13         | 79          | 681       | 16%   |
| packages/browser-sdk/src/local.ts                                 | 13         | 38          | 172       | 34%   |
| apps/web/src/core-plugins/tasks/web/Tasks.tsx                     | 13         | 43          | 658       | 30%   |
| apps/web/src/server/api/bots/bots.routes.ts                       | 13         | 56          | 309       | 23%   |
| apps/web/src/core-plugins/routines/server/routines.service.ts     | 12         | 27          | 345       | 44%   |
| apps/web/src/client/components/shell/BotsSection.tsx              | 12         | 35          | 262       | 34%   |
| apps/web/src/server/env.ts                                        | 12         | 40          | 241       | 30%   |
| apps/web/src/client/App.tsx                                       | 11         | 69          | 188       | 16%   |
| packages/agent/src/index.ts                                       | 11         | 95          | 212       | 12%   |
| vitest.config.server.ts                                           | 11         | 19          | 89        | 58%   |
| apps/web/src/server/db/schema.ts                                  | 11         | 66          | 744       | 17%   |
| apps/web/src/client/pages/settings/SettingsPage.tsx               | 11         | 42          | 148       | 26%   |
| apps/web/src/client/pages/chats/ChatsLayout.tsx                   | 10         | 32          | 104       | 31%   |
| apps/web/src/core-plugins/memory/web/Memory.tsx                   | 10         | 29          | 592       | 34%   |
| apps/web/src/client/components/Transcript.tsx                     | 10         | 24          | 223       | 42%   |
| apps/web/src/server/app-root.ts                                   | 10         | 61          | 185       | 16%   |
| apps/web/src/core-plugins/connections/web/AddConnectionDialog.tsx | 9          | 21          | 499       | 43%   |

### Top 15 directories (files directly inside)

| directory                                  | corrective | all commits | now     |
| ------------------------------------------ | ---------- | ----------- | ------- |
| (root)                                     | 77         | 256         | deleted |
| tests/server/routes                        | 70         | 199         | exists  |
| apps/web/src/client/components             | 63         | 205         | exists  |
| tests/server/app/agent                     | 63         | 227         | exists  |
| docs/features                              | 62         | 306         | exists  |
| tests/client/pages                         | 57         | 251         | exists  |
| apps/web/src/server/api/bots               | 56         | 217         | exists  |
| apps/web/src/client/lib                    | 53         | 212         | exists  |
| scripts                                    | 53         | 122         | exists  |
| tests/client/components                    | 50         | 176         | exists  |
| apps/web/src/client/pages/code             | 44         | 171         | deleted |
| packages/agent/src                         | 41         | 188         | exists  |
| tests/server/checks                        | 41         | 95          | exists  |
| apps/web/src/server/api/code               | 41         | 139         | deleted |
| .agents/skills/verify-tiny-agents/journeys | 40         | 144         | exists  |

Three of the hot product files are wiring points that every feature edits: `bots.runtime.ts`, `entry.node.ts`, `AppShell.tsx` (inferred). Size alone does not predict fixes: `ChatPane.tsx` is 443 lines and still first, and rule R24 keeps every file under 800.

## Fix-after-feature latency (measured)

A feature commit = `feat`, or a subject with add/new/let/show/bring, not in the corrective set. Corrective commits over 60 files are left out.

| Window | features | with a corrected source file | file touches corrected after | control: corrected in the same window before |
| ------ | -------- | ---------------------------- | ---------------------------- | -------------------------------------------- |
| 1 day  | 143      | 69 (48%)                     | 295 of 2,555 (12%)           | 120 (5%)                                     |
| 3 days | 136      | 82 (60%)                     | 384 of 2,280 (17%)           | 255 (11%)                                    |
| 7 days | 135      | 97 (72%)                     | 578 of 2,272 (25%)           | 423 (19%)                                    |

60% of features see a file they touched corrected within 3 days. The control matters: these files are busy anyway, so only the excess (17% against 11% of file touches; 12% against 5% at one day) can be put down to the feature.

**Fix on fix:** 227 of 387 corrective commits with source files (59%) touch a file that another corrective commit touched in the 3 days before.

## Churn (measured)

- 48 of 307 corrective commits with product source touched only files that have since been deleted; 132 touched at least one.
- 25% of the lines changed by corrective commits (10,085 of 40,928) are in files that no longer exist.
- 436,406 product source lines were ever added; 175,982 are in the tree. Branch commits merged beside their squash inflate the first number.
- 105 commits start with `Code:`, a surface that was deleted on 14 and 15 Dec.

## Main was red, by the commit's own words (read, 21 commits)

15 of the 21 are after 27 Nov, the day all gates were restored to CI.

- 81eeb1b6 2026-10-30 Keep server error messages without a code; fix stale e2e selectors
- 21b45096 2026-11-01 Tests: date the one-time routine fixtures next year
- c69d75a6 2026-11-20 Quiet bots: message_owner is how a bot speaks on wakes you didn't send (#397)
- 8ff84f9e 2026-11-22 feat(lint): R17, no silent fallbacks; the browser refuses a HeadlessChrome user agent (#49
- 067e9dc5 2026-11-27 Every static gate runs in CI again, and client tests stop flaking on Base UI exits (#604)
- 2270c838 2026-11-27 Inputs that turn on a safety check are required (#584)
- ec67cfbb 2026-11-30 Call the live browser card's status and driver through the converted browser client (#660)
- 5a711bfb 2026-12-02 App friction pass 3: four fixes and 11 stale verify journeys (#672)
- 6fa1153d 2026-12-03 Fix the two tests main CI found on GitHub runners (#687)
- d53904c9 2026-12-04 Load markdown beside the app; trim Sentry CLI and better-sqlite3 extras from the image (#6
- 66ec4aee 2026-12-03 Smaller Docker image, lower boot memory peak, load pages on demand (#693)
- 9dfba612 2026-12-08 Browser: one-line action errors and browser_run script tool (#745)
- 4f6dceaf 2026-12-09 ci: fit the tiny-ci runners, and fix the Android build (#754)
- 1ddababf 2026-12-09 ci: swap for the Android jobs on 4 GB tiny-ci runners
- 57748646 2026-12-11 Bring the Android wire fixture test in step with main's tools toolkit and review file hash
- 57369310 2026-12-11 Update three browser tests to main's code-mode messages
- 3b2f1e46 2026-12-14 Fix main CI: re-record the routines golden trace, fetch Robolectric's runtime from a mirro
- 021fbf78 2026-12-15 Get main CI green: follow the reset-context chat and new palette in e2e, refresh the vault
- 8ade16fa 2026-12-15 Get main CI green: cancel the egress proxy's lookups on close, and let login wait for the
- f16bc5f3 2026-12-17 The Android wire checks match the server again, so the Android job goes green (#892)
- d7ecc024 2026-12-20 Android tasks build and release again, and suggestion buttons line up under the title (#90

## Re-fixed clusters (measured)

Corrective commits with at most 15 source files that share 30% of their files and a subject keyword within 30 days, chained. One chain of 59 around `packages/agent` and CI scripts is too loose to read and is left out here (it is in `analysis.txt`).

- [9] 202d0101 11-17 Code: run independent awaits together; Submit review keeps i; bc1ea4e4 11-17 Code: the review's assistant side is its own component; c3f14635 11-18 Tests: the PR review header fixture has the assistant field ; 1a4285a4 11-18 Code: a review of a thread's PR shows the thread's worktree ; c6c94a06 11-19 Code: a thread merged from the PR tab keeps its PR tab and p; a1bb5282 11-22 Code: poll the review through its own effect event; 02963ddb 11-27 Archive a Code thread through one sequence (#593); 008c8bc1 12-06 Mark an agent review as reviewing before its turn starts (#7; be118e77 12-08 fix(reviews): read the review report when the owner asks int
- [8] db1c8aa2 10-19 feat: routines engine (issue #18 phase A); ae0d7c60 10-19 fix: routines fail with guidance when the job queue is disab; 56aec160 10-19 test: fix conversationId type in the queue-disabled regressi; d8aae923 10-19 fix: reject routine create before the row exists when the qu; ba068e89 10-30 Routines: refuse past one-time schedules and never re-arm a ; 21b45096 11-01 Tests: date the one-time routine fixtures next year; 35642ff1 11-06 One owner for a routine's armed state; 1dcf0d74 11-30 Scope routine, task, and code tools to the calling conversat
- [8] a0a82688 11-06 Vault: an unknown passkey at step-up no longer signs the own; b824aeca 11-07 fix(auth): sign the owner out only when the session guard re; 4bd27ac3 11-07 fix(auth): refuse a session whose account no longer exists (; 8e324738 11-21 fix(vault): save new 1Password items while Connect syncs, an; aa491b10 11-23 Vault submit step-up, Claude engine run cap, authenticated C; cb563631 11-27 fix(vault): accept a username in an email-typed sign-in fiel; aedd94c1 11-27 Fill a credential request once, and save new 1Password items; 0f294c6e 12-06 Creating a vault item removes its stored secret when the row
- [6] 98262274 12-06 e2e: follow the current chat, sidebar and permission UI; cou; b2175fa5 12-13 Fix stale e2e assertions in routines and terminal specs; f1da21a6 12-13 Enable the sandbox feature in the terminal nav e2e test; a6804775 12-13 Give the routines e2e test a 120s timeout; 4a08ef17 12-14 Terminal e2e: find Terminal in the sidebar, not the removed ; 021fbf78 12-15 Get main CI green: follow the reset-context chat and new pal
- [5] 8dd01ad7 10-21 fix: memory issue; 4b8a557b 10-30 Memory: fix capture/injection bugs and add forget (#64); 3b90890c 11-05 Memory ledger: a restored row that expires again reserves no; be57734b 11-17 Memory edits go through the ledger, so an edit never makes a; dc9da254 12-06 Let a bot's memory learn a replaced or expired fact again (#
- [5] 0d5e3cd0 10-30 Sidebar: make the unread dot visible (#71); 39390c51 10-30 Sidebar: hide a row's time while its menu is open (#93 follo; 56994ac6 11-23 Keep sidebar controls reachable and keyboard-accessible; 68b39cf9 11-27 Give the sidebar a softer, Up.computer-like look (#588); 0701bc05 12-22 fix(sidebar): the pin mark sits level with the default-bot s
- [5] df8e704c 11-06 verify-tiny-agents: bound the feedback widget, fix two flaky; fb18b2f6 11-15 Rewrite DoD: workflow-e2e sends the vault step-up S4 require; 37615ead 12-06 verify skill: full-pass lists every journey, in a run that c; 48b4bf3c 12-06 Bring the stale verify journeys back to green; b9e0ad8c 12-06 Verify journeys: open folded tool groups, new step-up and ru
- [5] 95013924 11-08 Fix refresh and delete icon alignment in model account rows; 9f7db2a0 11-08 Models: a gateway custom provider's model added by id reache; e88ecdd6 11-23 OAuth state guard, step-up model probes, private-network tra; 47e38a4f 11-23 Enforce private-network refusal on saved-model test calls; 0534477d 12-17 The file-isolation guard lets timers that came due during a
- [4] 280ee0b2 10-18 fix(chats): new chat clears the transcript; New bot dialog n; 700d33c4 10-19 fix(chats): keep the bot menu at the right edge of the chat ; f6c9791d 10-19 fix(chats): follow the new turn when sending while scrolled ; d0cc17b7 10-21 fix(web): declutter mobile chat header (#43)
- [4] ddfc0206 11-07 fix(people): end a removed or unshared guest's live streams,; f2710a19 11-07 fix(bots): end every live connection to a deleted bot (#204); 991ff109 11-07 fix(bots): retry a deleted bot's releases at boot after a cr; 0bab5c81 11-23 Cap concurrent SSE streams per user; own-property language l
- [4] cfa13dbe 11-17 Code: show a running check's steps instead of a missing log; d0790723 11-17 Code: poll a running check's steps from its own effect, keye; a868d035 11-23 GitHub credential changes require step-up re-authentication; 5a317fb6 12-10 fix: keep Code's Changes pane in step with the file list aft
- [4] 7dd2e34c 11-29 Check the Android wire parsers against what the server sends; 57748646 12-11 Bring the Android wire fixture test in step with main's tool; f21e32b0 12-14 Bring stale golden traces and Android wire fixture tests in ; f16bc5f3 12-17 The Android wire checks match the server again, so the Andro
- [3] 4f13e1d8 10-19 fix: don't render an empty reply card on tool-only assistant; 31152cc7 10-19 fix: render tool call details with the CodeBlock component; a4684f26 10-19 fix: shiki-highlight JSON in tool call Input/Output blocks
- [3] e21c1a22 11-02 fix: E2E audit round — memory race, dialogs, vault gating, m; 4a6e9064 11-13 fix(web): mobile drawer matches desktop, secondary pages sta; 29860137 11-29 Keep keyboard focus out of the closed phone drawer (#645)
- [3] feab2c21 11-21 Fail closed on unchecked names and unsealable tokens; #476 r; 14c42648 11-22 feat(gates): fail a branch that conflicts with main or reuse; c03e3b80 11-29 Bump the Android app's version in one step with pnpm mobile:
- [3] b4453295 11-29 Smoke-test every GET route and a DELETE in the pruned produc; 6227667e 12-09 fix: run browser_run from the production bundle; 916e64e4 12-11 Smoke: expect browser_run's bare string return
- [3] 370c0c9f 12-06 A one-time routine runs at its time while a Run now of it is; 57cbb86c 12-06 A routine's dispatches take turns, so Run now and its fire d; 29eb25ab 12-06 A routine run settled during its send stays settled (#727)
- [3] 58abebd7 12-12 Approval cards name the tool call_tool runs, and Always allo; 94ebba10 12-16 Stop the approval card flicker when pointing near its button; 58859a36 12-22 fix(approvals): "Always allow" on a tool called from a scrip
- [3] cdc74ab7 12-14 Fix stale model-picker waits in the chats e2e spec; a58f6bd5 12-14 Harden the past chats and steering e2e tests against slow ru; 70ccc1a4 12-16 Keep ⌘K past-chat list fresh on delete/continue and wait for
- [3] 9b53aceb 12-16 Every task write tells other tabs and the phone, so owner an; e32c501d 12-16 Bot chats and task threads answer approvals through one conv; 9397fd39 12-16 "Always allow for every bot" reaches every bot's chat at onc
- [2] dba673b7 10-18 fix(shell): mobile viewport overflows by the URL bar height; 25615bb8 10-30 fix(shell): show the wrong-password message with the fetch A
- [2] a111ade1 10-18 fix(app): address chat frictions found driving the app (#2-#; c45a691d 10-21 fix(web): address friction-audit issues #32-#37, #39-#44
- [2] 58bf1ba4 10-19 fix: vision side-call uses the custom glm-5.3-flash, not wor; 1d6353a8 10-19 fix: custom models declare image input; see_image no longer
- [2] 5834ce62 11-01 Tests: date the Routines page once-schedule test next year; 8280e292 11-01 Tests: give the Routines page tests a 15 s timeout
- [2] 2efb91b1 11-02 fix(ui): settings tab strip scrolls on mobile; storage folde; a9cc44df 11-27 Fix four app-wide frictions: Settings deep links, phone menu
- [2] 05e0844c 11-03 Shelley: send extra headers (SHELLEY_HEADERS) for a require-; 919c89af 11-03 Shelley: send X-Exedev-Userid: exedev, as the owner's VM exp
- [2] 2987d1ab 11-07 fix(core): key rate limits on the socket peer unless it is a; af458857 11-07 fix(core): rate-limit IPv6 clients per /64 and trust IPv6 pr
- [2] 3026259b 11-08 fix(tests): mock modelsApi.available in the models settings ; efb249ff 12-06 Fix a flaky models settings test; remove test-only repointTh
- [2] 836915a0 11-17 Code composer: clear the mention list's blur timer on unmoun; 4db460ff 12-06 Code composer keeps what you type while a message is still s
- [2] e1a86413 11-18 Claude plan bots get the model's tool descriptions; MCP desc; 4e526b18 12-06 Check MCP sign-in redirects hop by hop; close a session whos
- [2] 32130c32 11-23 Hide Kbd shortcut hints from the accessible name; f60de39e 11-23 Code on phones: no key hints on touch, pane tabs fit, branch
- [2] 32e66908 11-23 CI: give lint and the secret scan room; Files tree compares ; c30169f4 11-29 Scan every page at phone width for layout bugs, in CI (#650)
- [2] 5a7bb029 11-27 Bot avatars: bring back the DiceBear gaze illustrations on w; 67abad90 12-15 Bot avatars: load DiceBear illustrations again (ADR 0043) (#
- [2] b3c3a39e 11-27 Poll the Claude Code sign-in only while its harness runs (#5; 067e9dc5 11-27 Every static gate runs in CI again, and client tests stop fl
- [2] 43225b29 11-27 Send a project's default model only to the project's own age; 7486d414 12-13 New-thread composer keeps the picked agent and model on refr
- [2] a228b211 12-06 Verify goldens: number trace rows, retry the chat's ? key, m; e273ac02 12-10 fix: portable worktree reads on macOS, settings link on sand
- [2] b2c119da 12-06 Take the turn checkpoint under the thread's send lock (#708); 9a32af23 12-08 fix(code): take a checkpoint only while holding the send loc
- [2] 89eb8653 12-11 Android: give the browser_save_secret approval its null comm; b9e552af 12-22 fix(android): say what the web says before a secret is used
- [2] d5248478 12-14 Enable Sentry logging for application logs (#812); da16c351 12-22 Log every failed bot turn, and flush logs before a crash exi
- [2] 58c61a4c 12-15 Enforce dayjs for date and time operations (R32); 4a24afbd 12-15 fix: add .js extension to dayjs/plugin ESM imports
- [2] eae5cc59 12-18 fix(android): line task buttons up with the task title (#896; d7ecc024 12-20 Android tasks build and release again, and suggestion button
- [2] 53b3abd1 12-22 fix(coding): a failed sandbox run says why, and its notice n; e22dc9c5 12-22 fix(bots): deleting a bot stops its sandbox coding runs (#95
- [2] 5470677c 12-23 fix(plugins): a test can restore the owner's page plugins, s; b508b68b 12-23 fix(plugins): a broken owner plugin can no longer take the a
