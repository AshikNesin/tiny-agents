# Lane: current structure and its enforcement

Measured on `origin/main` b2313509 (#989), in a throwaway clone, Node 24.24.0, 4 cores, 15 GB. The checkout in
/home/user/tiny-agents is one commit behind (d8efcd18, #988); #989 changed 61 files and none of the counts below by much.
**M** = measured, **I** = inferred. Raw script output: `findings/raw/`.

Rerun, with `T=docs/research-notes/agent-pitfalls-2026-12-23/tools` and `R=<clone>`:

| Script                                                                     | Gives                                                                           |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `node $T/structure-map.mjs $R`                                             | sizes, area edges, largest files, fan-in/out, flat directories, barrels, cycles |
| `node $T/plugin-coupling.mjs $R`                                           | core <-> plugin edges, plugin -> plugin, import cycles                          |
| `node $T/duplicate-lists.mjs $R`                                           | string lists repeated across files, Kotlin included                             |
| `node $T/enforcement.mjs $R`                                               | escape hatches, except lists, baselines, mocks, words of agent text             |
| `node $T/rules-levels.mjs $R`                                              | rules.md rows by enforcer                                                       |
| `node $T/adr-reach.mjs $R`                                                 | ADR paths, live and stale                                                       |
| `$T/time-loops.sh $R <log dir>`                                            | wall time of the four loops                                                     |
| `$T/probe.sh <throwaway clone> <name> <file> <perl substitution> <tests…>` | makes one edit, reports which checks notice, restores it                        |

Limits: the import scripts read imports with a regular expression, not the compiler (good to a few percent). Kotlin tests were
not run. One layout failure was caused by my clone's long path (section 5).

## 1. Map (M)

2,250 code files, 336,836 lines. Tests are 119k lines of TypeScript plus 12k of Kotlin.

| Area                                                                                                   | Files    | Lines           | Holds                                                                |
| ------------------------------------------------------------------------------------------------------ | -------- | --------------- | -------------------------------------------------------------------- |
| tests/server                                                                                           | 412      | 86,236          | server tests, repo-shape checks (`tests/server/checks`), fixtures    |
| apps/web/src/core-plugins                                                                              | 311      | 34,481          | 30 plugins; tasks 6.8k, t3code 3.8k, connections 3.7k, routines 3.1k |
| tests/client                                                                                           | 196      | 33,037          | client tests                                                         |
| mobile/android (main / tests)                                                                          | 138 / 62 | 23,694 / 11,939 | native app                                                           |
| apps/web/src/client                                                                                    | 222      | 23,564          | shell, chat, settings                                                |
| apps/web/src/server                                                                                    | 156      | 22,279          | API, plugin host, database                                           |
| packages/agent                                                                                         | 85       | 16,258          | runtime on pi-durable, gate, toolkits                                |
| packages/ui, core, shell, jobs, ai                                                                     | 246      | 30,577          | groot kit, synced from another repo                                  |
| browser-sdk, sandbox-sdk, computer-sdk, sandbox, live-view, t3code, cli, plugin, std, chrome-extension | 109      | 14,335          | SDKs and small packages                                              |
| apps/web/src/shared                                                                                    | 38       | 2,378           | wire types, state machines                                           |

Package direction is clean and acyclic (M): `std` <- `sandbox-sdk` <- `browser-sdk`, `computer-sdk` <- `sandbox` <- `agent` <- `plugin`
<- `apps/web`; `core` <- `shell`, `jobs`. The trouble is inside `apps/web`, where everything can reach everything:

| Edge inside apps/web/src                 | Import statements                               |
| ---------------------------------------- | ----------------------------------------------- |
| core-plugins -> server / client / shared | 281 / 259 / 142                                 |
| server -> core-plugins                   | 54 (30 of them the list in `server/plugins.ts`) |
| client -> core-plugins                   | 61 (17 of them the list in `client/plugins.ts`) |

- 31 core files, beyond the list files and generated hosts, import a plugin door. They name 15 of the 30 plugins.
  `server/app-root.ts` alone has 10 plugin imports.
- Plugins import 56 of 156 server files, 77 of 224 client files and 23 of 38 shared files directly. So there is no plugin API
  smaller than "the core" (I).
- Plugin to plugin: tasks -> routines 12, self-heal -> t3code 11, tasks -> t3code 10, tasks -> artifacts 3, t3code -> connections 2, t3code -> tasks 1.
- **One static import cycle joins 111 server files** (31 core, 80 in 20 plugins). If `server/plugins.ts` imported nothing, the largest
  cycle would be 22. Nine core files close the loop by importing `server/plugins.ts`: `sandbox-places`, `browser-places`,
  `browser.sessions`, `bot-toolkits`, `bots.owner`, `bots.runtime`, and three `owner-plugins.*`. ADR 0060 already works round
  this ("a function, not a constant, because a plugin's module imports parts of the core that import the list back").

## 2. Reader load (M)

Largest hand-written product files: `computer-sdk/src/helper-script.ts` 1,009; `core/src/notification/notification.service.ts` 844 (kit);
`mobile/.../WireApp.kt` 804; `server/db/schema.ts` 744; `AddModelsDialog.tsx` 735; `browser-sdk/src/page-session.ts` 690;
`ChatComposer.tsx` 686; `agent/src/runtime.ts` 681. All 40 are in `raw/map.txt`.
Source files over 300 lines: 134; over 500: 41; over 700: 8; over 800: 6. **File size is under control; it is not the problem (I).**

| Hotspot                     | Count                                                                                                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Fan-out                     | generated plugin hosts 134 and 119; `agent/src/index.ts` 50; `server/plugins.ts` 48; `entry.node.ts` 47; `app-root.ts` 39; `TaskPage.tsx` 39                                         |
| Fan-in (non-test)           | `ui/lib/utils` 142; `agent/index` 116; `std/index` 105; `server/db/index` 92; `client/lib/errors` 63; `app-root` 62; `shared/api/bots` 50; `server/plugins` 47                       |
| Flat directories > 40 files | docs/adr 122; client/lib 74; tests/server/app/agent 68; tests/client/lib 62; scripts 50; tests/client/components 49; agent/src/toolkits 41 (rest are migrations, demo assets, notes) |
| Barrels                     | `agent/index` 50 re-exports, 116 importers; `ui/index` 30 (19 `*`), 19 importers; `ai/index` 15 (10 `*`); `t3code/server/public.ts` 13; `tasks/web/public.ts` 8                      |

`client/lib` mixes API callers, stores, hooks, chat rules, formatting and plugin loading in one flat folder.
Tests for one plugin are spread over up to 12 directories (tasks), 11 (routines), 9 (connections, t3code).

## 3. One fact in several places

`duplicate-lists.mjs` finds 559 string lists of three or more; 64 groups repeat across files (M, includes harmless repeats).
I made nine small edits and ran both typechecks plus eight test files (Android wire, repo shape, state machines, wire types):

| Edit                                                         | Copies                                                                                                                      | What noticed (M)                                     |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| New chat tool status in `agent/src/types.ts`                 | TS union, Kotlin `ToolStatus`                                                                                               | web only: 1 type error. **Android: nothing**         |
| New attachment format in `agent/src/toolkits/attachments.ts` | union, two zod enums (`uploads.extraction.ts:271`, `uploads.service.ts:205`)                                                | **nothing**                                          |
| New hand-off state                                           | machine, `handoffs.store.ts` lists, Kotlin labels                                                                           | 0 type errors; `task-words.test.ts` failed           |
| New model role                                               | `agent/model-roles.ts`, `shared/api/models.ts`, `models.schema.ts`                                                          | 1 type error, in `wire-types.test.ts`, not at a copy |
| New task priority (agent, or contract)                       | 6 places                                                                                                                    | 2 / 3 type errors                                    |
| New vault kind                                               | agent `VAULT_KINDS`, `types.ts:66`, `vault.schema.ts:3`, `local.ts:50`, `Vault.tsx:9`, `VaultList.tsx:220`, 4 Kotlin `when` | 15 type errors                                       |
| New provider kind; new peer refusal reason                   | 3; 2                                                                                                                        | 7; 1 type errors                                     |

Then I ran **everything** on the first two together, with the one web type error fixed: typecheck, lint, all 17 other gates,
migrations, 3,668 server and 1,481 client tests all passed (M; only the layout gate, e2e and Kotlin were left out).

- A new tool status becomes **Done** on the phone: `ToolStatus.of(...) ?: Done` (`WireChat.kt:25`); message status falls to Done too (`:230`).
  The recorded fixtures only hold states the recording reached. The Kotlin workflow runs only for PRs that touch `mobile/**`.
- A new attachment format type-checks because `z.ZodType<AttachmentContent>` accepts a schema _narrower_ than the type. The value then
  fails when it is read back. That annotation style appears in 33 files.

So TypeScript already guards most copies. Two gaps stay open: Kotlin, and zod enums annotated with `z.ZodType<T>`.

| Fact                                                   | Copies                                                                                   | Kept in step by                                        | One owner instead?                                                                                                         |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| Wire shapes                                            | `shared/api` + contracts; 162 Kotlin declarations in 5 `Wire*.kt`                        | recorded JSON, both-way key check (`WireFixturesTest`) | Shapes are well held. **Enums are not**: write the state lists into the same fixture folder and have a Kotlin test compare |
| Approval, task and hand-off words                      | web TS, Kotlin                                                                           | two recorded-words tests                               | could ship from the server or a generated Kotlin file                                                                      |
| Endpoints Android calls                                | Kotlin strings, `endpoints.json` (285 routes)                                            | `ApiPathsTest`, `request-bodies.test.ts`               | fine as is                                                                                                                 |
| zod enums vs unions (kinds, formats, roles, approvals) | 2 to 6                                                                                   | types, one way only                                    | declare the `as const` list once, derive union and `z.enum`                                                                |
| Plugin list                                            | folder, `server/plugins.ts`, `client/plugins.ts`                                         | `plugin-shape.test.ts`                                 | could be generated; the check is cheap and works                                                                           |
| Modules a run-time plugin may import                   | plugin imports, 3 `*.gen.ts`                                                             | codegen + `plugin-host.test.ts`                        | already generated, but the test is outside `verify:static`                                                                 |
| Which packages a rule covers                           | R10, R24, R28, R33, duplicate check, R11 name lists, tsconfig paths ×2, tsconfig include | **nothing**                                            | yes: derive from `packages/*` (section 4)                                                                                  |
| Rule ids                                               | `rules.md`, `boundaries.ts`                                                              | gate "Rule table"                                      | `rules.md` could be printed from the rules                                                                                 |
| Migrations vs schema; typecheck and check coverage     | 2 each                                                                                   | gates                                                  | right as they are                                                                                                          |

## 4. Enforcement inventory

26 gates (M): 5 typecheck, 1 lint and format, 1 layout, 2 migrations, 17 others. `boundaries.ts`: 48 written rule entries, 36 ids, some mapped over several scopes.
Four gates only compare two copies: Rule table, Checks coverage, Typecheck coverage, Migrations up to date.

| Strongest enforcer of the 102 rows in rules.md | Rows (M)                                                                                                                                                     |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Architecture (cannot be written)               | 0 as a named class; about 5 of the "types" rows work this way (I): `routes()` takes a tier, `endpoint()`, required `viewer`/`run`, `transport`, Kotlin `key` |
| Types                                          | 6                                                                                                                                                            |
| Lint                                           | 34                                                                                                                                                           |
| CI check                                       | 18                                                                                                                                                           |
| Test                                           | 41                                                                                                                                                           |
| Prose                                          | 3                                                                                                                                                            |

Prose only: the 3 rows (name the owner, never a copy; a test fails first; turn corrections into checks) and, in AGENTS.md, mock only
what you do not own (server side; the client side is R21), expected values are literals, read the ADR first, open an issue for unrelated bugs.

**The rules hold.** Escape hatches in product code (M): 0 `@ts-ignore`, 0 `@ts-expect-error`; `as any` 3 (all in `packages/ai`, synced);
`as unknown as` 14; lint-disable 14. In tests: `as unknown as` 115, `as never` 172.
Baselines: Outtrue 118 findings (59 layout-only-classname, 42 rebuilt primitives, 12 raw values, 5 important), shrink-only; endpoint ratchet 1 exception, 0
unconverted; kit removals 0; old modules 28 paths. Longest `except`: R3 11, R28 8, R17 7, R22 6, R32 6.

Holes (M):

- **R11 is a denylist of package names.** The rule says `computer-sdk` imports only `sandbox-sdk`. I added files there importing
  `@tiny-agents/std` and `@tiny-agents/t3code`: lint passed both and caught only `@tiny-agents/agent`. The list still names four packages that no longer
  exist (code, git, github, models) and leaves out std, t3code, cli.
- **Package scopes are typed by hand.** R24 (800 lines) covers agent, ai, sandbox, std. `computer-sdk/helper-script.ts` is 1,009 lines, though
  rules.md says "no source file in a tiny-agents package". R28 (no raw outbound) skips t3code, cli and the SDKs. The duplicate check skips
  sandbox-sdk. A new package gets none of these rules, silently.
- **One fix message points at a place that is gone.** `feature-shape.test.ts:77` says to mount a route in `server/api/<x>/<x>.plugin.ts`. No such
  file exists since ADR 0124; its reader at line 115 is dead.
- **Two rules teach the coupling.** R12's message sends all module state to `app-root.ts`, so plugin state lands in a core file: 56 fields,
  10 plugin imports. `plugin-shape.test.ts` allows any core file to import any plugin door, so the 32nd such file is as legal as the first.

## 5. Feedback loops (M, one run each, this machine)

| Loop                                          | Wall time                      |
| --------------------------------------------- | ------------------------------ |
| `pnpm install` (warm store / first)           | 3 s / 18 s                     |
| `pnpm verify:static`, cold / warm             | 125 s / 107 s                  |
| — without the layout gate (I, by subtraction) | about 49 s / 38 s              |
| `pnpm test`                                   | 98 s, 3,668 passed, 34 skipped |
| `pnpm test:client`                            | 124 s, 1,481 passed            |

Slowest gates, cold / warm: Layout 76.5 / 69.1; Typecheck server 26.7 / 5.3; Typecheck coverage 26.1 / 28.4; Lint 21.5 / 17.4;
Typecheck client 19.2 / 4.5; Kit export guard 12.5 / 10.5; Dead code 11.1 / 17.1.
The static runs exited 1 only on Layout: Settings > Plugins prints the data folder path and overflows at 390px when that path is long. My clone's
path is long. A real but minor bug; CI's shorter path hides it.

589 TypeScript test files (386 server, 186 client, 14 e2e, 3 other), 58 Kotlin, about 4,650 cases.
`vi.mock`: 26 calls on repo code in 25 files (20 are `@/lib/sse`, which R21 allows by name; 3 `@groot/core/logger`), 31 on outside modules in 24 files.
**Loops are fast and mocking is rare. Neither needs work (I).** But the shape tests (plugin, feature, shared, generated host, wire) run in `pnpm test`, not in `verify:static`.

## 6. More than one way

| Job                                   | Ways, with files / uses (M)                                                                                   | Verdict (I)                            |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| A plugin giving something to the core | `surface` fields; `give` slots; doors (`public.ts`) that 31 core files import; `App` fields                   | the real one: four ways, no rule picks |
| Loading data in apps/web              | `useResource` 27/41; raw `useQuery` 7/8 (one is `useResource` itself)                                         | small; R15 catches only effects        |
| Writes and toasts                     | apps/web: `useMutation` 17/59 + `toast.*` 70/214. Kit: `useAction` 10/27, `useToastMutation` 2/8 (deprecated) | kit vs app split                       |
| Error text                            | `client/lib/errors.ts` vs `shell/lib/feedback.ts`, each with its own `OFFLINE_MESSAGE` and different words    | two answers for one failure            |
| Schemas                               | zod 111 files; typebox 31, all in packages/agent (pi-durable's tool format)                                   | justified                              |
| Tool groups                           | Capability 234 uses, Toolkit 232, Toolset 40 across 65 names                                                  | one idea, three words                  |
| Plugin tables                         | 5 in `schema.<plugin>.ts`; tasks, skills, connections, memories, routines still in `schema.ts`                | unfinished move                        |
| State stores                          | zustand 12 files, context 22, `useSyncExternalStore` 8                                                        | normal                                 |
| Routers, routes, SSE                  | one each; ratchet finished                                                                                    | done                                   |

Legacy: 29 `@deprecated` notes, nearly all in the synced kit (core, jobs, shell). `db/legacy-copy.ts` and one memory migration are live code. knip is clean, with
4 rule groups off. **There is little dead code to copy (I).**

## 7. What an agent is told on entry (M)

| Text                                                 | Files | Words                   |
| ---------------------------------------------------- | ----- | ----------------------- |
| AGENTS.md + CLAUDE.md (loaded)                       | 2     | 318 (2,500-byte budget) |
| mobile/AGENTS.md                                     | 1     | 900                     |
| docs/reference/rules.md (says it need not be loaded) | 1     | 2,877                   |
| docs features, guides, reference, design, examples   | 29    | 28,909                  |
| .agents (verify features)                            | 44    | 29,171                  |
| ADRs                                                 | 122   | 79,437                  |
| Research notes                                       | 14    | 85,820                  |

- No map says which directory owns what. AGENTS.md does not mention plugins, `core-plugins/`, slots or doors. The only "where code goes" table is in mobile/AGENTS.md.
- AGENTS.md says to read the ADR before reversing a decision, but **1 of 1,274 source files names an ADR**, comments are banned (R16), and 140 files are
  named by some ADR. 25 ADR headers say superseded or amended; 30 of 268 file paths in ADRs (11%) are gone. Lint messages are the only working pointer.
- **More prose is not the fix.** ADR 0059 tested it: full docs scored 17.82, domain text 17.95, a 1.6 KB AGENTS.md 17.57 out of 20, below the 2-point bar.
  `SKILL.md` for verify-tiny-agents was removed for that reason. Prefer structure and failure messages.

## Five problems most likely to make a locally correct change globally wrong

1. **The core/plugin line is a convention, not a boundary.** 31 core files name 15 plugins; 111 files in one cycle. An agent that copies
   `bots.routes.ts` or `app-root.ts` adds coupling that every check accepts, against the owner's "no core edits".
   Smallest step: freeze the 31 as a shrink-only list (as the endpoint ratchet did), let a plugin own its state, move the list reads behind `app()`.
2. **Kotlin turns unknown states into "Done".** Proven above: every check that ran passed. 154 string `when` branches in 19 Kotlin files.
   Smallest step: record state lists beside the wire fixtures, plus one Kotlin test; make the fallback visible, not Done.
3. **Rules cover only the packages someone typed.** Denylist and scope lists have drifted; two forbidden imports passed lint.
   Smallest step: allowlists, with scopes read from `packages/*`.
4. **A list declared twice, with a one-way check.** The attachment format passed every check and would fail at run time.
   Smallest step: one `as const` list per fact, with a lint against `z.ZodType<T>` around a literal enum.
5. **A plugin is not one folder yet.** Tables in `schema.ts`, state in `app-root.ts`, tests in up to 12 directories, generated hosts whose check is only in
   `pnpm test`, and nothing on entry says so. An agent that opens the folder sees a part and believes it is the whole.
   Smallest step: finish ADR 0124 for tables, state and tests, and extend `plugin-shape` to refuse the rest.

Ranking is judgment. 2, 3 and 4 were demonstrated by an edit; 1 and 5 rest on counts and the text of the checks.
Leave alone: file sizes, loop speed, routing, endpoint declarations, dead code, mocks.
