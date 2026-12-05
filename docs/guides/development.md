# Development workflow

Day-to-day commands, the conventions every module follows, and adding a
feature end to end.

## Commands

| Command                                                                                             | What it does                                                                                                                                                |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                                                                                          | Migrate + seed SQLite, then Hono + Vite (HMR) on one port, under portless when installed                                                                    |
| `pnpm check` · `pnpm lint` · `pnpm format`                                                          | Vite+ (Oxlint + Oxfmt)                                                                                                                                      |
| `pnpm typecheck` · `typecheck:client` · `typecheck:e2e` · `typecheck:kit`                           | The `typecheck` gates in `scripts/gates.mjs`, incremental (`node_modules/.cache/tsc`) · client only · e2e only · the kit consumer fixture                   |
| `pnpm test` · `pnpm test:watch`                                                                     | Server tests (Vitest, in-memory SQLite per file)                                                                                                            |
| `pnpm test:client` · `pnpm test:all` · `pnpm test:e2e`                                              | Client tests (jsdom) · both suites · Playwright                                                                                                             |
| `pnpm test:durations`                                                                               | Rerun both suites and record each file's time in `tests/durations.json`, which CI's shards split by, and each slow test's share of its timeout              |
| `pnpm build`                                                                                        | `dist/client` (Vite) + `dist/server/bundle.js` (esbuild) + `dist/server/drizzle`                                                                            |
| `pnpm start`                                                                                        | Run the production bundle                                                                                                                                   |
| `pnpm local`                                                                                        | Run a built release that updates itself from git — see [Local updates](./local-updates.md)                                                                  |
| `pnpm db:generate [--name x]`                                                                       | drizzle-kit: schema diff → `apps/web/drizzle/NNNN_x.sql`                                                                                                    |
| `pnpm db:migrate`                                                                                   | Apply migrations to the local SQLite file                                                                                                                   |
| `pnpm db:seed`                                                                                      | Demo user (idempotent; also applies migrations)                                                                                                             |
| `pnpm db:studio`                                                                                    | Drizzle Studio on the local database                                                                                                                        |
| `pnpm sandbox:up` · `:down` · `:logs` · `:shell` · `:reset`                                         | The local sandbox container — see [Local sandbox](./local-sandbox.md)                                                                                       |
| `pnpm secrets:rotate`                                                                               | Re-seal MCP and vault secrets under a new `SECRETS_KEY`                                                                                                     |
| `pnpm test:e2e:ui`                                                                                  | Playwright in interactive UI mode                                                                                                                           |
| `pnpm dev:debug`                                                                                    | The dev server under `node --inspect`                                                                                                                       |
| `pnpm site:build`                                                                                   | Rebuild the marketing site's demo bundle (`site/`)                                                                                                          |
| `pnpm doctor`                                                                                       | React diagnostics scan                                                                                                                                      |
| `pnpm groot:setup` · `groot:check` · `groot:sync` · `groot:resolve` · `groot:upstream`              | Boilerplate sync — see [Sync](./sync.md)                                                                                                                    |
| `pnpm changeset` · `changeset:version` · `changeset:status`                                         | Record and version changes — see [Sync](./sync.md)                                                                                                          |
| `pnpm check:tokens` · `check:closure` · `check:coverage` · `check:changesets` · `check:pnpm-policy` | Design tokens · bundle imports are declared deps · test-area and gate coverage · changeset gate · pnpm supply-chain settings                                |
| `pnpm check:doc-refs`                                                                               | Doc paths, links and `pnpm` scripts all exist                                                                                                               |
| `pnpm check:migrations-immutable`                                                                   | Fails when the branch edits or deletes a migration that is on main                                                                                          |
| `pnpm check:dead`                                                                                   | Unused files and exports (knip)                                                                                                                             |
| `pnpm build:client`                                                                                 | The Vite half of `pnpm build`                                                                                                                               |
| `pnpm prepare`                                                                                      | Runs on `pnpm install`: hook paths + Vite+ config (internal)                                                                                                |
| `pnpm verify:static` · `pnpm verify`                                                                | The static gates in `scripts/gates.mjs`, in parallel where possible, reporting every failure (`--job <job>` for one CI job's gates) · plus both test suites |

Commits and pushes run git hooks in every worktree; their scripts own what
runs, and [Git hooks](./precommit-hooks.md) names them. [AGENTS.md](../../AGENTS.md)
pairs each rule with the gate that enforces it.

The pre-commit secret scan never skips. `scripts/gitleaks.sh` finds the
gitleaks release `scripts/gitleaks-pin.sh` pins (the one CI installs), on
`PATH` or in `~/.cache/tiny-agents/`, and downloads and sha256-checks it there
on the first commit. Offline with no copy, the commit fails and says how to
fix it. The hook scans the staged changes with `.gitleaks.toml`, as CI scans
each pushed commit, so write a test password as `randomUUID()`, not a quoted
literal.

## Conventions

| Convention          | Detail                                                                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Validate first      | `await parseBody(c, schema)`, `parseQuery`, `parseId` — never read `c.req.json()` directly                                                                   |
| Return the envelope | `ok(c, data, status?)` / `noContent(c)`; the client unwraps `data`                                                                                           |
| Throw Boom          | `Boom.notFound()`, `Boom.badRequest()`, …; never build error JSON by hand                                                                                    |
| Query builder only  | `db.select() / insert() / update() / delete()`; raw `sql` only where Drizzle cannot express it                                                               |
| Timestamps          | `integer({ mode: "timestamp_ms" })`; reuse `timestamps` from `@groot/core/database/schema`                                                                   |
| Logging             | `logger.info({ data }, "message")` from `@groot/core/logger`; no `console.log`                                                                               |
| Config and env      | Tunables from `config.*`, secrets from the validated env; adding one: [Configuration](../reference/config.md#env-vs-config)                                  |
| Imports             | `vite-plus/test` in tests; `@groot/core/<path>` to the module itself (`@groot/core/auth/auth.service`; feature folders have no barrel); `@groot/jobs/server` |
| Auth guard          | Mount under the protected sub-app in `createWebApp()`; `requireUser(c)` for the caller                                                                       |

## Adding a feature

Copy the shape of an existing feature rather than a recipe here; routines is
the reference ([Routines](../features/routines.md)). A feature declares its
endpoints once in `apps/web/src/shared/api/<feature>.ts`, serves them with
`routes().on()` in `apps/web/src/server/api/<feature>/`, mounts them (and any
jobs) in `FEATURES` in `apps/web/src/server/api/features.ts`, and loads client
data through `useResource`. The lint rules, `pnpm check:endpoints` and the
feature-shape test reject any other shape, and their messages name the fix.
`pnpm routes` lists every route with its tier.

## Iteration loop

1. `pnpm dev` (server restarts on change via `tsx watch`; the client has HMR)
2. Change code
3. `pnpm test` (or `pnpm test:watch`) and `pnpm check`
4. Schema changed? `pnpm db:generate` and commit `apps/web/drizzle/`
5. `pnpm changeset`, or a `.no-release/` reason for an internal change; `pnpm check:changesets` names what is missing
6. Update docs if behaviour changed
