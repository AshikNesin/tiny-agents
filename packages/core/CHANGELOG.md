# @groot/core

## 3.0.0

### Major Changes

- [#215](https://github.com/AshikNesin/groot/pull/215) [`5b25511`](https://github.com/AshikNesin/groot/commit/5b255115dfbd48c1d7f307cc26092e9c97806e38) Thanks [@AshikNesin](https://github.com/AshikNesin)! - **Breaking:** the sign-in, JWT and cookie names deprecated in core 2.2 are gone, and so is the `uploadPaths` option. Replace each:
  
  - `login(data)` (`@groot/core/auth/auth.service`): `startSession(c, await authenticate(data))`, with `authenticate` from the same module and `startSession` from `@groot/core/session`.
  - `createFirstUser(data)` (`@groot/core/auth/auth.service`): `startSession(c, await setupFirstUser(data))`, with `setupFirstUser` from the same module.
  - `verifyAuthentication({ response })` (`@groot/core/passkey/passkey.service`): `startSession(c, await authenticatePasskey({ response }))`, with `authenticatePasskey` from the same module.
  - `jwtAuthMiddleware` (`@groot/core/middlewares/jwt-auth.middleware`): `requireSession` from `@groot/core/session`.
  - `generateToken` (`@groot/core/utils/jwt.utils`): `signSessionToken` from `@groot/core/session/token`.
  - `verifyToken` (`@groot/core/utils/jwt.utils`): `verifySessionToken` from `@groot/core/session`.
  - `jwtExpiresInMs` (`@groot/core/utils/jwt.utils`): `sessionLifetimeMs` from `@groot/core/session/token`.
  - `setAuthCookie` (`@groot/core/utils/auth-cookie.utils`): `startSession` sets the cookie. Alone, `setSessionCookie` from `@groot/core/session/cookie`.
  - `clearAuthCookie` (`@groot/core/utils/auth-cookie.utils`): `endSession` from `@groot/core/session` clears it. Alone, `clearSessionCookie` from `@groot/core/session/cookie`.
  - `extractAuthToken` (`@groot/core/utils/auth-cookie.utils`): `requireSession` reads the token. Alone, `readSessionToken` from `@groot/core/session/cookie`.
  - `createApp({ uploadPaths })`: put `routeBodyLimit(bytes)` from `@groot/core/middlewares/body-limit.middleware` on the upload route.
  
  `startSession` returns the `{ token, user }` that the old sign-ins returned. With no request at hand, `issueSession(account)` from `@groot/core/session/token` returns it without setting a cookie. The `skip` argument of `defaultBodyLimit` is now deprecated.

- [#205](https://github.com/AshikNesin/groot/pull/205) [`5cadb34`](https://github.com/AshikNesin/groot/commit/5cadb341ecf3a9f511ac3592427d5bbced46bc4b) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Server code that also runs on Workers can no longer use transactions or Node modules by mistake.
  
  **Breaking:** `Database`, the type of `db`, no longer has a callable `transaction()`, because D1 has none. Calling it is a type error that names the alternatives. Lint rules R2 (no `node:` imports) and R7 (no transactions) now cover all of `packages/` and `apps/web/src/server/`. Before, R2 covered only `packages/core/src` and R7 only `packages/*/src`.
  
  To upgrade:
  
  - An app that runs on Workers replaces each `db.transaction()` with one statement, a compare-and-set update or an idempotent retry, and moves `node:` imports to `apps/web/src/server/db/node.ts` or `entry.node.ts`.
  - An app that runs only on Node deletes `apps/web/src/server/entry.worker.ts`, which lifts R2 and R7 from its server code, and calls the new `nodeDb()` from `@groot/core/database/node` where it called `db.transaction()`.
  - A package of your own under `packages/` that imports `node:` modules fails R2, even in an app that runs only on Node. Add it to `NODE_FILES` in `scripts/lint/boundaries.ts` as `packages/<name>/**`, or move the code to `apps/web/src/server/`.
  - A helper that takes `db` as drizzle's `BaseSQLiteDatabase` takes `Database` instead.
  
  Some transactions still compile and pass lint, and then fail on D1: one through `db as any`, `db as BaseSQLiteDatabase<...>` or a cast that reaches `$client`, and a raw ``db.run(sql`BEGIN`)``.

### Minor Changes

- [#195](https://github.com/AshikNesin/groot/pull/195) [`f813025`](https://github.com/AshikNesin/groot/commit/f813025cc74b5bd3d2fe9ed78f0c37fbaf1e90fb) Thanks [@AshikNesin](https://github.com/AshikNesin)! - `@groot/ai` takes over tiny-agents' provider layer, and `AIClient` is rebuilt on it. New: provider accounts and model rows (`buildProviders`, `createModelCatalog` with roles the app declares, extra provider kinds), a `tiny-ai-gateway` kind that sends `X-App-Name`, model discovery and endpoint detection at `@groot/ai/discovery`, and test calls. PDFs now reach Claude as `document` blocks on every route, `generateObject` forces the tool where the model allows it and reads JSON written as text, and a file the model cannot read is refused before sending.
  
  **Breaking:** `new AI({ provider, model, apiKey, baseUrl, headers })` becomes `new AI({ account, model, appName })`. Build the account with `gatewayAccount(env)` or `providerAccount({ kind, baseUrl, apiKey: () => key })`; no key is read from `process.env` any more. `resolveModel`, `@groot/ai/model`, `AnyModel` and the `provider`, `reasoning` and `input` options are gone (pass `model: { upstreamId, reasoning, imageInput }`), `raw()` returns `{ models, model, validateToolCall }`, and `registerFauxProvider` is replaced by `createFauxAI`. pi-ai is pinned to 1.6.0. `@groot/core`'s env gains the optional `TINY_AIGW_BASE_URL` and `TINY_AIGW_API_KEY`.

- [#211](https://github.com/AshikNesin/groot/pull/211) [`e792241`](https://github.com/AshikNesin/groot/commit/e792241d670f50d2b367dc5a44d800be37decf8d) Thanks [@AshikNesin](https://github.com/AshikNesin)! - One contract per API slice, shared by the server and the client. `apiClient`
  and plain Hono routers still work, so nothing has to change.
  
  - `defineContract("/posts", { … })` from `@groot/core/contract` declares each
    endpoint's route, request schemas and response schema. `contractRoutes`
    (`@groot/core/contract-routes`) answers it, and `contractClient`
    (`@groot/shell/lib/contract-client`) calls it. A wrong path, a wrong body and
    a missing or renamed response field are type errors. The server parses each
    answer with its schema, and `z.object()` drops the fields it does not name.
    `z.custom<T>()` and `z.looseObject()` drop nothing: a `users` row returned
    through one sends its password hash. An answer that does not match is a `500`.
    Uploads (`form`), downloads and streams (`returns: bytes`) are covered. ADR
    0007 has the reasons.
  - Lint rule R14 fails a `*.schema.ts`, `wire-types.ts` or contract module that
    imports server code, because the browser bundles it. To upgrade a child
    project, move the Drizzle tables of any `*.schema.ts` of yours to a
    `schema.ts`.
  - The todos slice uses a contract and is the one to copy.

- [#213](https://github.com/AshikNesin/groot/pull/213) [`2bcf17a`](https://github.com/AshikNesin/groot/commit/2bcf17ac465e7783dc68c3535ffa5a919e1356fb) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A write no longer trusts an earlier read that another request can outdate.
  
  - New `KvStore.update(key, change, ttlMs?)` changes a value based on its current one without losing a racing update. It throws if `change` returns `undefined` or a promise. `KvStore.has` is deprecated: decide with `take`, `add`, `update` or `claim`, and read with `get`.
  - Of two racing passkey sign-ins that send the same signature count, as a cloned authenticator does, one signs in. Both did.
  - A login that re-hashes an old password no longer overwrites a password changed meanwhile.
  - First-run setup inserts one account however many requests race. It used to insert each and delete the losers, and a request that stopped halfway left a second admin.
  - The loser of a race answers the right error: 409 "User with this email already exists" for one email created twice, 404 for one passkey deleted twice, and 404 for a file deleted while it is copied.
  - `enqueue` with a `singletonKey` queues the job when the holder of the key finishes meanwhile. It used to throw.
  - New lint rule R15: `pnpm check` fails when a function reads a table or kv key and then writes it, unless the write's `WHERE` checks more than the row's identity.
  
  To upgrade a child project: where R15 fires, put what the read checked in the write's `WHERE`, or add `onConflictDoNothing()` to an insert, and treat an empty `RETURNING` as "someone else got there first". Where the write does not depend on the read, disable the line with `// oxlint-disable-next-line repo/no-read-then-write -- <reason>`. "Writes that depend on a read" in `docs/guides/development.md` has the cases.

- [#220](https://github.com/AshikNesin/groot/pull/220) [`6d0475a`](https://github.com/AshikNesin/groot/commit/6d0475abce871f1b5a41f2d47988f532e1f604bc) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Auth (`/api/v1/auth`) and passkeys (`/api/v1/passkey`) have one contract each,
  `authContract` (`@groot/core/auth/auth.schema`) and `passkeyContract`
  (`@groot/core/passkey/passkey.schema`), which the server answers and the shell
  calls. The requests, the answers, the cookie, the rate limits and every export
  are the same as before, so nothing has to change, with two exceptions for code
  of your own:
  
  - `response` in `verifyRegistrationSchema` and `verifyAuthenticationSchema` has
    the WebAuthn library's type, and was `any`. It is still not checked at run
    time. Code that reads a field the library does not name stops compiling.
  - The API sends the fields that the two contracts name. If you added a public
    field to an account or a passkey in the kit's services, name it there too, or
    it is left out of the answer.

- [#217](https://github.com/AshikNesin/groot/pull/217) [`06d7139`](https://github.com/AshikNesin/groot/commit/06d71399eeadb8454391d5d25be5b4548c9c4691) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The settings API and the MCP account API (`/api/v1/settings`, `/api/v1/mcp`)
  each have one contract, `appSettingsContract` and `mcpAccountContract`, which
  the server answers and the shell calls. The requests, the answers and the
  routers' exports are the same as before, so nothing has to change.
  
  - `mcpAccountApi` (`@groot/shell/services/mcp`) calls the MCP account API, and
    `mcpService` is deprecated. Replace `mcpService.deleteKey(id)` with
    `mcpAccountApi.deleteKey({ params: { id } })`, `mcpService.createKey(input)`
    with `mcpAccountApi.createKey({ body: input })`, and
    `mcpService.decide(id, approve)` with
    `mcpAccountApi.decide({ params: { id }, body: { approve } })`.

- [#218](https://github.com/AshikNesin/groot/pull/218) [`73f30a7`](https://github.com/AshikNesin/groot/commit/73f30a71de7638e7c00da50cc7ee3bd1e27f69f4) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The storage API (`/api/v1/storage`) has one contract, `storageContract`
  (`@groot/core/storage/storage.schema`), which the server answers and
  `storageApi` calls. The requests, the answers, `storageRoutes` and `storageApi`
  are the same as before, so nothing has to change. Three calls that the server
  always refused, `storageApi.deleteFolder` with `""`, `"."` or `".."`, now reject
  before a request is sent.

- [#193](https://github.com/AshikNesin/groot/pull/193) [`7edf016`](https://github.com/AshikNesin/groot/commit/7edf016c4b2fce20c2166a67b7db04f6cf89aef9) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Fixes from tiny-agents: `Boom.upstreamFailed` (424) for a failed dependency, and the error handler answers 502/504 as 424, which Cloudflare's proxy passes through instead of replacing with its own page. `RP_ID` now defaults to `ORIGIN`'s hostname, so production needs only `ORIGIN`. Login accepts any non-empty password, so a short wrong one is "invalid credentials", not a length-policy error.

- [#222](https://github.com/AshikNesin/groot/pull/222) [`f5c18b6`](https://github.com/AshikNesin/groot/commit/f5c18b606804ccba8df56ba1d35042d838a80262) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A feature is one declaration. `defineFeature({ name, access, base, routes, jobs, tools })` from `@groot/core/feature` says who may call a slice and names its routes, jobs and MCP tools. `createApp({ features })` mounts each one behind the guard that its `access` names: `"public"`, `"session"` or `"admin"`. Leaving out `access` is a type error. A feature, a job or an MCP tool set (`defineTools()`) that no app lists stops the boot. ADR 0008 has the reasons.
  
  The kit's slices are features too: `authFeature`, `passkeyFeature`, `storageFeature`, `appSettingsFeature`, `mcpAccountFeature`, `mcpFeature()` and `jobsFeature`. Every route answers as before. `jobRoutes` is deprecated and works as before. `Contract["base"]` is now typed `` `/${string}` ``, which `defineContract` already asked for.
  
  Nothing has to move at once. `createApp({ routes })`, every router export and `registerJobs()` still work, alone or next to `features`. The new lint rule R18 reports `routes` in a `createApp()` call and a route mounted on the app it returns. In a child project it is a warning, so `pnpm check` still passes, and the next major of `groot` makes it an error. To upgrade a child project in one step, or feature by feature:
  
  1. In `app.ts`, list the kit features you mount: `const features = [authFeature, passkeyFeature, storageFeature, …]`. Each is next to its router, such as `@groot/core/storage/storage.feature`. Pass them as `createApp({ features: [...features, mcpFeature(features, createMcpServer)] })`. Drop `MCP_OPEN_CORS_PATHS` from `openCorsPaths`, because `mcpFeature` brings it, and drop the routers from `routes(app)`.
  2. Wrap each router of your own: `export const postsFeature = defineFeature({ name: "posts", access, base: "/posts", routes })`. A router on the guarded `api` sub-app is `"session"`, and one that also ran `requireAdmin` is `"admin"`. A router mounted on `app` itself is `"public"`, with a `path` from the root in place of `base` when it is outside `/api/v1`. Name its unguarded routes in `open`. The boot error lists them, so check that each one is meant to be open before you copy it.
  3. First give each job a `defineJob()` definition, as this release's notes on typed jobs say. Then list the definitions in the feature's `jobs`, and call `registerJobs(features.flatMap((feature) => feature.jobs))`.
  4. Turn `registerPostTools(server, caller)` into `export const postTools = defineTools("posts", (server, caller) => { … })`, set it as the feature's `tools`, and drop its call in `mcp/server.ts`.
  5. Keep a router that has not moved in `routes(app)`. It is mounted before the session guard, so it needs a guard of its own. While that guard covers `/api/v1`, a request to a feature checks the session twice.

- [#237](https://github.com/AshikNesin/groot/pull/237) [`98e4573`](https://github.com/AshikNesin/groot/commit/98e4573332dec3614d5c37482bfc45af96005da8) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A public feature names each of its routes that answers a signed-out caller: `defineFeature({ access: "public", open: ["POST /login"], … })`. Every other route of it needs `requireSession`, `requireAdmin` or `adminAuthMiddleware` before it. `createApp()` reads the route table, wildcards and patterns such as `/by/:tag{[a-z]+}` included. It does not boot when a route has no guard and no name in `open`, or when `open` names a route that is not open. So a feature made public by mistake fails the typecheck and every server test, in a child project too.
  
  - The boot also refuses two features with one name or one path, and a `base` or `path` that does not start with `/`.
  - `openRoutes(router)` from `@groot/core/open-routes` lists the routes of any router or app that have no guard before them. Use it in a test of your own app.
  - `tests/server/core/app-features.test.ts` also finds a feature that no file imports in `packages/<name>/src`, and in `.tsx`, `.mts` and `.cts` files. In a child project it leaves out the kit's packages, because you list only the kit features that you need.
  - R18 also reports `routes` in an options variable, a spread or a quoted key, and an app reached through a cast, an alias or a namespace import. Only a file named `entry.*` may answer `*`, because it serves the client. In a child project these are warnings, as the rest of R18 is.

- [#239](https://github.com/AshikNesin/groot/pull/239) [`ef665c8`](https://github.com/AshikNesin/groot/commit/ef665c87f5a4949264f80de613622d6079ac2943) Thanks [@AshikNesin](https://github.com/AshikNesin)! - No credential is hardcoded in the repository or its development defaults.
  
  - Unset development `JWT_SECRET_KEY` and `ADMIN_AUTH_KEY` values are now
    generated randomly per process instead of fixed `dev-only-*` literals.
    Production still requires both to be set. Set them in `.env` for development
    sessions or admin API keys that survive a restart.
  - `scripts/seed.ts` seeds only the three todos; no demo account or password is
    created. On a fresh database `/login` sends you to `/setup` to create your
    first account.
  - The login page no longer prefills or displays demo credentials, and
    `.dev.vars.example` ships empty secret values with generation instructions.
  - The gitleaks gate also scans the whole working tree, so a credential that
    predates the pushed commit range or sits in an untracked file fails `pnpm
    verify`. Changelogs are allowlisted because the built-in generic-api-key rule
    false-positives on prose there.
  - E2E tests and the verify-groot harness create a fresh random-password admin
    through `/api/v1/auth/setup` instead of signing in with a committed demo
    account.

- [#193](https://github.com/AshikNesin/groot/pull/193) [`7edf016`](https://github.com/AshikNesin/groot/commit/7edf016c4b2fce20c2166a67b7db04f6cf89aef9) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Logs can be exported to an OpenTelemetry collector over OTLP/HTTP, turned on by the standard `OTEL_EXPORTER_OTLP_(LOGS_)ENDPOINT` variables (`@groot/core/logger/otlp`, wired into the Node entry). The logger gains `addLogForwarder`, which ships every record the console gets to any other destination. See `docs/guides/log-export.md`.

- [#219](https://github.com/AshikNesin/groot/pull/219) [`71d9754`](https://github.com/AshikNesin/groot/commit/71d975400c951e11dfff71b467c0c4dd9469f4a3) Thanks [@AshikNesin](https://github.com/AshikNesin)! - `parseInput(input, schema)` is exported from
  `@groot/core/utils/controller.utils`. It validates any input the way `parseBody`
  and `parseQuery` do, with the same `400`. In a handler of `contractRoutes`, use
  it for a route param that needs a schema, and name the param:
  `parseInput({ id: params.id }, schema)`. Renaming the param in the contract then
  fails the typecheck, which `parseParams(c, schema)` cannot do.

- [#218](https://github.com/AshikNesin/groot/pull/218) [`73f30a7`](https://github.com/AshikNesin/groot/commit/73f30a71de7638e7c00da50cc7ee3bd1e27f69f4) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The settings API answers with only what `AppSetting` declares. This matters only
  for a row that your code wrote to the `APP_SETTING` kv namespace without
  `@groot/core/settings/app-settings.service`:
  
  - A field that `AppSetting` does not declare is left out of the responses.
  - A row that is not an object (a bare string, number or list), or whose
    `metadata` is not `{ description?: string, updatedAt: string }`, is left out of
    `GET /settings` and of the service's `getAll()`, which log an error with its
    key. `GET /settings/:key` answers `500` for it, and `get()` throws for a row
    that is not an object. Save the row again with `upsert()`. A row with no
    `metadata` is still listed.

### Patch Changes

- [#207](https://github.com/AshikNesin/groot/pull/207) [`760373e`](https://github.com/AshikNesin/groot/commit/760373e8521cff359a3218af9d77bb0e731fe034) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A failed action always tells the person.
  
  - `useUploadFiles`, `useDeleteFiles`, `useCreateFolder`, `useDeleteFolder` and `useRenameFile` (`@groot/shell/pages/storage/hooks/useStorage`) toast a failure; they showed nothing. Their signatures are unchanged and `mutateAsync` still rejects, so drop a failure toast of your own around them. They are deprecated in favour of `useStorageBrowser()` or `useAction`.
  - An upload that stored only some files names at most three of the others. `failedFiles[].error` in the upload response no longer carries the storage error, which could name a path on the server's disk; the server logs it instead.
  - While the browser is offline, the hooks above fail at once and say so. They used to wait and send the write on reconnect.
  - New lint rule R12: `pnpm check` fails on an import of `useMutation` or `MutationObserver` from `@tanstack/react-query`.
  
  To upgrade a child project: move each raw `useMutation` to `useAction` from `@groot/shell/lib/feedback`.

- [#202](https://github.com/AshikNesin/groot/pull/202) [`2367dbb`](https://github.com/AshikNesin/groot/commit/2367dbb2975c05b298659efa2823c4faa8410194) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Fixes found while syncing a child project.
  
  - `SearchSelect` takes an `id`, so a `<label htmlFor>` can name its trigger.
  - `check:action-pinning` also checks actions in a sub-path of their repo
    (`gradle/actions/setup-gradle@v4`), which it skipped.
  - The synced setup tests no longer call the jobs API, which not every child
    project mounts.
  - The comments on `CORS_ALLOWED_ORIGINS` and the docs on `logout()` match what
    the code does.

- [#221](https://github.com/AshikNesin/groot/pull/221) [`bfec0d4`](https://github.com/AshikNesin/groot/commit/bfec0d4ec4b652b730aaffdc44d079275d90ec05) Thanks [@AshikNesin](https://github.com/AshikNesin)! - New lint rule R17: call an API through `contractClient(contract)`, never through
  `apiClient`. `apiClient.onUnauthorized` stays allowed, and so do tests.
  
  In a child project R17 is a warning, so `pnpm check` still passes. It prints one
  line for each place in your own code that uses `apiClient`. The next major
  of `groot` makes it an error. In groot itself it is an error now.
  
  To upgrade a child project:
  
  1. Before that major, move each slice that R17 names, in any order. Write its
     `defineContract()` in the slice's `*.schema.ts`, answer it with
     `contractRoutes()`, and replace each `apiClient` call with the function that
     `contractClient()` gives. `docs/features/todos.md` shows each step.
  2. A contract cannot send a request header of its own (a step-up token). Keep
     such a call on `apiClient`, under
     `// oxlint-disable-next-line repo/no-raw-api-client -- <why>`.
  
  If your todos slice, or one copied from it, has `createdAt: z.string()` in its
  response schema, make it and `updatedAt` `z.string().nullable()`. One row with a
  date that cannot be read otherwise makes the whole list a `500`. The server
  typecheck passes before you do, because the sync deletes
  `tests/server/api/todos.test.ts`, which tested groot's own todos. If you kept a
  copy of that test, change its `Json` type in the same commit, or the typecheck
  fails on it:
  
  ```ts
  type Json<T> = T extends Date ? string | null : T;
  ```
  
  When an answer does not match its contract, the `500` carries no cookie that the
  handler set, so a sign-in that fails this way leaves no session behind.
  
  - `POST /auth/logout` clears the session cookie with the attributes it was set
    with (`HttpOnly`, `SameSite`, and `Secure` in production).
  - `POST /passkey/login/verify` answers `400` when the credential id in `response`
    is missing or not text. It was a `500` or a `401`.

- [#243](https://github.com/AshikNesin/groot/pull/243) [`9fd5e9e`](https://github.com/AshikNesin/groot/commit/9fd5e9ee4df1bc004712eac16613a9d31cd310ab) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Node local storage lists one folder level by reading only that directory instead of walking every nested directory and sorting all of its keys on each page. Listing the root of a 10,000-file account (100 folders × 100 files) measured ~10x faster over HTTP (35.5 ms → 3.5 ms p50) and ~16x with 20,000 files; the response and pagination are unchanged.

## 2.5.3

### Patch Changes

- [#915](https://github.com/AshikNesin/tiny-agents/pull/915) [`d35cd2a`](https://github.com/AshikNesin/tiny-agents/commit/d35cd2aa3db1d931d841a2adb994fdf49ccdc70e) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Send the lowest-priority Web Push messages, such as the startup one, with an urgency Google's push service accepts, and record why a push service refused a message (`webpush.ts`).

## 2.5.2

### Patch Changes

- [#795](https://github.com/AshikNesin/tiny-agents/pull/795) [`a41a575`](https://github.com/AshikNesin/tiny-agents/commit/a41a57574cd7301eb28510e372138cddb3f8b850) Thanks [@AshikNesin](https://github.com/AshikNesin)! - When GitHub, an outside worker or another service refuses, the app now answers 424 with that service's reason instead of 502. Cloudflare replaced every 502 with its own "Bad gateway" page, so the reason never reached the screen.

## 2.5.1

### Patch Changes

- [#691](https://github.com/AshikNesin/tiny-agents/pull/691) [`cd24d2d`](https://github.com/AshikNesin/tiny-agents/commit/cd24d2d07a908a4b68047cb0f201902bb643b462) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The passkey library loads on the first passkey request, not at boot.

## 2.5.0

### Minor Changes

- [#674](https://github.com/AshikNesin/tiny-agents/pull/674) [`c095e87`](https://github.com/AshikNesin/tiny-agents/commit/c095e87f609504129ba08c16b49ac428a5394734) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Fewer env variables. Pushover keys, the TinyFish key, the browser's private hosts, language and time zone, the sandbox outbound allowlist, the desktop size and packages and the bots' time zone move to Settings (Notifications and Features), sealed with `SECRETS_KEY`; their old env variables still work and win. `TZ` is now only the fallback for the bots' time zone. `RP_ID` defaults to the host of `ORIGIN`, so it no longer needs to be set. **Breaking.** `BROWSER_IDLE_MINUTES` and `COMPUTER_IDLE_MINUTES` are gone (fixed at 10 minutes), and the unused `CLOUDFLARE_*` and `DEFAULT_MODEL` are no longer read. Core adds `readPushoverCredentials()`; shell's `NotificationSettings` takes a `pushoverSetup` node.

## 2.4.2

### Patch Changes

- [`e511da5`](https://github.com/AshikNesin/tiny-agents/commit/e511da53df9f14db7849c0cdf861c34e2689baac) Thanks [@ampagent](https://github.com/ampagent)! - Tightened five check-then-act races and added input caps on the job admin API. Two concurrent creates of the same task idempotency key or skill name now return the existing row or a clean 409 instead of a raw SqliteError 500; a passkey rename that loses a race with its delete says 404 instead of crashing; registering the same credential twice concurrently says 409; and a kv entry refreshed while a stale read was expiring it survives. Singleton jobs are now enforced by a partial unique index on (name, singleton_key) for created and active states, so two concurrent enqueues of one singleton key create one job. Job options are capped (100 bulk-rerun ids, retryLimit ≤ 100, priority and delays bounded) and job log responses are limited to 500 rows.

- [`e511da5`](https://github.com/AshikNesin/tiny-agents/commit/e511da53df9f14db7849c0cdf861c34e2689baac) Thanks [@ampagent](https://github.com/ampagent)! - Security fixes from the audit. A routine's webhook URL token is no longer written to request logs, error reports or Sentry: hook paths log as `/api/v1/routines/hooks/[redacted]` on every outcome, including 404s and oversized deliveries. A tool that throws on the Claude plan engine has its error scrubbed of registered vault secrets before the model reads it. The auto-review classifier state scrubs first and clips after, so a secret straddling the clip limit no longer reaches the classifier. The Claude worker no longer passes its own `CLAUDE_WORKER_TOKEN` or `CLAUDE_WORKER_PORT` into the Claude Code subprocess environment, or into its git subprocesses; the worker keeps its token for authenticating the app's connection.

- [`e511da5`](https://github.com/AshikNesin/tiny-agents/commit/e511da53df9f14db7849c0cdf861c34e2689baac) Thanks [@ampagent](https://github.com/ampagent)! - Passwords hash with PBKDF2 at 600,000 iterations (OWASP's current floor) instead of 100,000. Existing hashes stay valid, and the next successful password login re-hashes the account at the new count, the same path bcrypt hashes already took.
  
  An admin-key check that fails now counts against a per-IP limit (10 failed keys per 15 minutes by default, `config.rateLimits.adminKey`), so the header can't be brute-forced online; correct keys are never counted.
  
  SECRETS_KEY must hold at least 32 bytes of key material (counted after base64 or hex decoding) before it seals anything; a weaker key gets a clear error naming the variable instead of silently encrypting with low entropy. Reading is unchanged: values sealed before the floor still open, so an operator can tighten the key with `pnpm secrets:rotate` without losing data.

## 2.4.0

### Minor Changes

- [#178](https://github.com/AshikNesin/groot/pull/178) [`cb37122`](https://github.com/AshikNesin/groot/commit/cb37122eed238dbd14f60ffb1cc4214f2bf8fa68) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The jobs API (`/api/v1/jobs`) is admin-only. Its own comment called it an admin
  API, but it only required a session, so any signed-in user could create jobs
  with arbitrary payloads, overwrite schedules and purge the queue. Every route
  now answers `403` to a session that is not an admin.
  
  Users gain an `isAdmin` column. It is read from the database row on every
  request, never from the session token, so promoting or demoting an account
  takes effect at once. `requireAdmin` (`@groot/core/session`) is the guard, and
  `jobRoutes` applies it itself, so any app that mounts it is covered.
  
  - The first account (first-run setup) is an admin. On an existing install the
    migration promotes the lowest-id account, so someone can still open the
    dashboard after upgrading.
  - `SessionUser` and `/auth/me` include `isAdmin`.
  - A `NavDestination` can be `adminOnly`: `useShellConfig()` hides it from
    non-admins in the sidebar, the account menu and ⌘K, and
    `<ProtectedRoute adminOnly>` keeps them off the page. The Jobs page is marked
    this way in the app.

- [#178](https://github.com/AshikNesin/groot/pull/178) [`cb37122`](https://github.com/AshikNesin/groot/commit/cb37122eed238dbd14f60ffb1cc4214f2bf8fa68) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Defaults that failed open now fail closed.
  
  - **`ADMIN_AUTH_KEY` must be at least 32 characters in production**, the same
    floor as `JWT_SECRET_KEY`. It is the only guard on user management and could
    be a single character. The admin routes are rate limited too
    (`config.rateLimits.admin`, 10 per 15 minutes; `ADMIN_RATE_LIMITER` on
    Workers), with their own budget so it cannot lock a person out of login.
  - **An empty `CORS_ALLOWED_ORIGINS` allows only the app's own `ORIGIN`**, where
    it used to reflect whichever origin asked. A separate frontend on another
    origin must now list it, as the docs already described.
  - **A crash no longer sends its message and stack to the client unless
    `NODE_ENV` is explicitly `development`.** It defaulted to development when
    unset, so a deployment that forgot the variable leaked stack traces.
  - A client-supplied `X-Request-Id` is used only if it is a short token of
    letters, digits, `-` and `_`; anything else (ANSI escapes, spaces, very long
    strings) is replaced by a fresh id. It goes into logs and back as a response
    header.

- [#178](https://github.com/AshikNesin/groot/pull/178) [`66f6efb`](https://github.com/AshikNesin/groot/commit/66f6efb5c9af1c643025dc566ff5fc8e67037713) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Logout ends every session of the account, not only the cookie in the browser
  that asked. Users gain a `tokenVersion`, a session token carries the value it
  was minted with, and `requireSession` refuses a token from an older one. So a
  stolen bearer token stops working when its owner logs out, where before it
  stayed valid for up to 30 days and nothing could revoke it.
  
  A token minted before this change carries no version and counts as
  generation 0, as existing rows do, so upgrading signs nobody out. Existing
  tokens keep working until their account logs out.
  
  `endSession()` is now async; the logout route awaits it. Every sign-in mints
  its token for the account's current generation, the deprecated service-level
  ones included, so none hands out a token that logout has superseded.

### Patch Changes

- [#178](https://github.com/AshikNesin/groot/pull/178) [`8fe9496`](https://github.com/AshikNesin/groot/commit/8fe949668a6a34e1710b9378683ecc03cf1ca843) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The app's default body limit no longer disappears for a whole request just
  because one matched route declares its own. Hono runs every handler that
  matches a path, so a route _without_ a limit that shared a path with a
  `routeBodyLimit` route, and was registered first, answered with no limit at
  all. The default now stays for such a request, as a ceiling at the largest
  limit a matched route declared. A route whose own limit runs first is still
  handed to it, so its `onError` wording is unchanged.

- [#178](https://github.com/AshikNesin/groot/pull/178) [`cb37122`](https://github.com/AshikNesin/groot/commit/cb37122eed238dbd14f60ffb1cc4214f2bf8fa68) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Fixes for races between a check and the write that follows it.
  
  - **A `singletonKey` now allows one pending job, however many enqueues race.**
    The rule was only a lookup before the insert, and concurrent `addJob` calls
    interleaved around it: 50 at once produced 50 jobs. A unique index
    (`jobs_singleton_idx`, on name and key where the job is `created` or
    `active`) enforces it in the database. The migration first cancels duplicates
    a database may already hold, keeping a running job over a waiting one, else
    the earliest.
  - **`kv.get()` no longer deletes a value written while it was expiring the old
    one.** The lazy delete of an expired row now matches the expiry it read.
  - **Renaming a passkey is one statement scoped to its owner.** The ownership
    check and the update were separate, and a passkey deleted in between turned
    the rename into a `500`; it answers `404` now.

- [#178](https://github.com/AshikNesin/groot/pull/178) [`651e710`](https://github.com/AshikNesin/groot/commit/651e71005e9a9b2abc510b0a95b37611015b692d) Thanks [@AshikNesin](https://github.com/AshikNesin)! - `POST /passkey/login/options` no longer reveals which emails belong to
  accounts that use passkeys. Sent an `email`, it narrowed `allowCredentials` to
  that user's passkeys, and left the list empty for any other address: an
  unauthenticated caller could probe emails with it, and received the account's
  credential IDs. Every request now gets an empty `allowCredentials`, so the
  browser offers the discoverable passkeys it holds for the site. The route still
  accepts `email` and ignores it, so a client that sends it keeps working.
  
  `generatePasskeyAuthenticationOptions()` takes no argument as a result.

- [#178](https://github.com/AshikNesin/groot/pull/178) [`23f14f6`](https://github.com/AshikNesin/groot/commit/23f14f6b843093bd06521bde13cbf592aee4127b) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The PBKDF2 iteration count for password hashes is
  `config.auth.passwordIterations` (default `100_000`), where it was a constant.
  Cloudflare Workers caps PBKDF2 at 100,000, so that stays the default. A
  deployment on Node only can raise it in its config; `apps/web/src/server/config.ts`
  explains when that is safe.
  
  A hash stores the count it was made with, so one from another count still
  verifies, and the next login re-hashes it. No migration is needed. The dummy
  hash an unknown email is checked against is now built from the configured
  count too. Had it kept the old one, an unknown email would have answered many
  times faster than a known one once the count was raised, revealing which
  emails have accounts.

- [#178](https://github.com/AshikNesin/groot/pull/178) [`05e6aef`](https://github.com/AshikNesin/groot/commit/05e6aefa150ed6dba7beb5c4a77ad518089dd8d9) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Smaller fixes, each with a test that failed before it.
  
  - **R2 `copy()` no longer reads the whole source object into memory.** It
    called `arrayBuffer()` before writing, which a large object cannot fit in a
    Workers isolate. It now hands `put` the source's stream, which R2 streams
    from object to object.
  - **Updating or deleting a todo answers `404` when the row is gone.** Each did
    an existence check and then the write; a todo deleted in between produced a
    `200` with no data. The write is the check now: an empty `RETURNING` is the
    `404`.
  - **A pending `confirm()` settles when `ConfirmProvider` unmounts.** Whoever
    awaited it was left waiting for ever, so the code after the `await`, its
    `finally` blocks included, never ran. It resolves `false`.
  - **The settings page keeps its prefix on a redirect.** For a section with an
    encoded slash (`/settings/a%2Fb`) the splat param decodes to two segments
    while the pathname has one, and the redirect went to `/account` instead of
    `/settings/account`. The pathname is now counted decoded. A pathname that is
    not valid percent-encoding is counted as it is.

- [#178](https://github.com/AshikNesin/groot/pull/178) [`cb37122`](https://github.com/AshikNesin/groot/commit/cb37122eed238dbd14f60ffb1cc4214f2bf8fa68) Thanks [@AshikNesin](https://github.com/AshikNesin)! - "View" on the Storage page no longer runs script from an uploaded file. It
  opened the file through a same-origin `blob:` URL, which dropped the
  `Content-Disposition: attachment` the download route sets for HTML, SVG, XML
  and JavaScript, so an uploaded `.html` ran its script with the viewer's
  session. Such files now open as plain text. The rule for which types are
  active is `isActiveContentType` in `@groot/core/storage/storage.schema`, shared
  by the route and the client.

## 2.4.1

### Patch Changes

- [#476](https://github.com/AshikNesin/tiny-agents/pull/476) [`2a6e3be`](https://github.com/AshikNesin/tiny-agents/commit/2a6e3bee57de3ce4edda6600220d12c9fb47c223) Thanks [@AshikNesin](https://github.com/AshikNesin)! - `NotificationService.forgetSettings()` and `NotificationHub.forgetSettings()` drop the cached notification settings, so the next read loads them from the store. The server test setup calls it after every file, because each file gets its own database.

- [#480](https://github.com/AshikNesin/tiny-agents/pull/480) [`feab2c2`](https://github.com/AshikNesin/tiny-agents/commit/feab2c2102bcc0022e5ff24cbcb6bd09f43bc6c7) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Notification settings no longer keep a stale copy when they are reloaded while an older read is still in flight.

- [#478](https://github.com/AshikNesin/tiny-agents/pull/478) [`2870261`](https://github.com/AshikNesin/tiny-agents/commit/2870261fd61ba1910258bc72144a0aa24f8155c1) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Client and server now share one copy of the rules they used to mirror: the question answer limit and the skip-reply marker (`@tiny-agents/agent/wire`), the routine schedule math (`apps/web/src/shared/routines-schedule.ts`) and the login and setup form schemas. Storage folders report `lastModified: null` instead of a 1970 date. `Layout` takes `chrome={false}` to drop its sidebar and mobile bar, and `Form` and `FormField` type their resolver and bound input without casts.

## 2.4.0

### Minor Changes

- [#327](https://github.com/AshikNesin/tiny-agents/pull/327) [`43b23c7`](https://github.com/AshikNesin/tiny-agents/commit/43b23c796fd28c56d5fd4543cd362c757d8e8b81) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Notifications go to one place at a time.
  
  - **One choice.** A new `deliverTo` setting (`webpush` for the phone app, `pushover`, `off`, or `auto`) replaces the per-channel `channels` switches. Only the chosen channel sends; `auto`, the default, is the phone app once a phone is registered, else Pushover.
  - **A simpler Settings → Notifications.** One "Phone app / Pushover / Off" picker shows only the chosen channel's details (its phones, or Pushover's status and test), then what to send and the log. `NotificationSettings` takes the app's extra `destinations`.

- [#322](https://github.com/AshikNesin/tiny-agents/pull/322) [`5eab443`](https://github.com/AshikNesin/tiny-agents/commit/5eab443f183191bd98717246038c2712c482faeb) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Phone notifications over Web Push (issue [#306](https://github.com/AshikNesin/tiny-agents/issues/306)), with no setup on the server.
  
  - **A Web Push channel beside Pushover.** The server makes its own VAPID key on first use and sends each registered device an end-to-end encrypted push (RFC 8291, RFC 8292) through Google's FCM on phones with Play services. No Firebase account, relay or env var.
  - **Devices.** `GET /notifications/vapid-key` and `/notifications/devices` (register, list, test, remove; owner only). Endpoints must be https and public. A device the push service forgot is revoked; one that keeps failing shows as failing.
  - **Approve from the notification.** Approval pushes carry the chat card's buttons for the app to show: Approve, Deny and Always allow for a tool, Approve, Deny and For this chat (when grantable) for a vault use.
  - **Taken back when answered.** Answering an approval or question anywhere takes its push off the phone; a reminder replaces the first push instead of stacking.
  - **Settings → Notifications** lists the phones with a test and remove each, and a switch for the whole channel.
  - `@groot/core`: `NotificationHub` fans each notification out to every channel, each with its own pipeline and log row; channels get the tag, event, path and buttons of what they send and an optional `dismiss(tag)`.

### Patch Changes

- [#469](https://github.com/AshikNesin/tiny-agents/pull/469) [`3c1db08`](https://github.com/AshikNesin/tiny-agents/commit/3c1db0887d400997468b07e9b6eaf16680310cb7) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Chat: a message sent just before a bot asks questions now dismisses them, instead of waiting as "Steering" until the questions are answered. A failed tool call says "failed" beside its label. Chat previews keep underscores inside names. On a phone, Chats with no bots yet shows the menu button. Notifications on a fresh server show the phone app, not an unset Pushover.

- [#460](https://github.com/AshikNesin/tiny-agents/pull/460) [`190dede`](https://github.com/AshikNesin/tiny-agents/commit/190dedebb005421039ab584d3dc44e630ae44990) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Remove code comments (ADR 0028)

## 2.3.1

### Patch Changes

- [`879de1d`](https://github.com/AshikNesin/tiny-agents/commit/879de1db33c332dfbf9ab98bb83fca2f53ed108a) Thanks [@claude](https://github.com/claude)! - Fixes from an end-to-end pass (friction issues [#240](https://github.com/AshikNesin/tiny-agents/issues/240)–[#244](https://github.com/AshikNesin/tiny-agents/issues/244)).
  
  - **Test servers can sign in for every test ([#240](https://github.com/AshikNesin/tiny-agents/issues/240)):** `AUTH_RATE_LIMIT_MAX` overrides the 20 sign-ins per 15 minutes. `pnpm test:e2e` and `ta-verify up` set it to 1000, and both login helpers now say when a login was rate-limited instead of failing as "still on /login".
  - **Old settings links work ([#241](https://github.com/AshikNesin/tiny-agents/issues/241)):** `/settings?tab=<id>` opens `/settings/<id>` (`general` → Account, `claude` → Models). The verify journeys follow the full-page Settings, and a client test fails when a journey or recipe names a page that no longer exists.
  - **No dead end on /code ([#242](https://github.com/AshikNesin/tiny-agents/issues/242)):** with no coding agent, the page keeps its "Back to tiny-agents" bar and links Settings → Models.
  - **E2E in containers ([#243](https://github.com/AshikNesin/tiny-agents/issues/243)):** `pnpm test:e2e` launches `PLAYWRIGHT_CHROMIUM_PATH`, or a Chromium pre-installed at `/opt/pw-browsers/chromium` when Playwright's own build is missing.
  - **Quieter logs ([#244](https://github.com/AshikNesin/tiny-agents/issues/244)):** 4xx errors are logged without a stack trace, and the session guard's 401 (every signed-out page load) at debug. `@groot/core/session` exports `isSessionInvalid()`.
## 2.3.0

### Minor Changes

- [#167](https://github.com/AshikNesin/groot/pull/167) [`5602ce2`](https://github.com/AshikNesin/groot/commit/5602ce274942bf678317547e339d15ac24cf58a9) Thanks [@AshikNesin](https://github.com/AshikNesin)! - feat(core): `routeBodyLimit(bytes, { onError })` words its own refusal
  
  A route that owns its body limit can now answer an oversized body itself, in
  place of Hono's bare 413: throw `Boom.entityTooLarge("Files can be up to 25
  MB.")` from `onError` and the app's error handler words it like any other
  refusal. Routes that needed a worded 413 no longer have to fall back to the
  deprecated `uploadPaths` option with their own `bodyLimit`.

### Patch Changes

- [#171](https://github.com/AshikNesin/groot/pull/171) [`3717cbe`](https://github.com/AshikNesin/groot/commit/3717cbe2237c3fe2c980496561dd31dbf42a5668) Thanks [@emeeran](https://github.com/emeeran)! - fix: tighten the implicit state machines in auth, passkeys, jobs and todos
  
  - core: deleting a passkey is one compare-and-set statement, so two
    concurrent deletes can no longer remove a user's last passkey. Passkey
    challenges record what they were issued for: a sign-in challenge no longer
    verifies a registration, and a registration challenge verifies only for the
    user it was issued to.
  - jobs: every move back to `created` clears `startedAt` and `completedAt`, so a
    resumed job no longer shows a start time. Every job delete goes through
    `deleteJobsWhere`, which drops the job's logs with it. `stop()` drops a
    re-run the in-flight tick asked for.
  - shell: `selectAuthStatus(state)` reads the session as one value (`unknown`,
    `signedOut`, `signedIn`). A failed sign-in no longer signs a signed-in user
    out locally, a `checkAuth()` answer that arrives after a sign-in is dropped,
    and `/login` waits for the setup check instead of flashing its form.
  - web: todos gain `completedAt` (migration `0002_todo_completed_at` backfills
    it from `updatedAt`), and `todo-cleanup` ages done todos by it, so editing a
    done todo no longer restarts its cleanup clock.
    A `PUT /todos/:id` that leaves out `completed` no longer reopens a done
    todo: `updateTodoSchema` stopped inheriting `completed`'s default.

## 2.2.0

### Minor Changes

- [#165](https://github.com/AshikNesin/groot/pull/165) [`b3039be`](https://github.com/AshikNesin/groot/commit/b3039befd01979bcdc9f655fcf41e55a47a8e879) Thanks [@AshikNesin](https://github.com/AshikNesin)! - fix(settings): adding an existing setting no longer wipes its value; drafts survive refetches
  
  "Add setting" saved `{}` through the `PUT` upsert, so adding a key that
  already existed replaced its value. The settings page also replaced unsaved
  edits whenever a refetch brought a new server value, and switching settings
  dropped a dirty draft without a word.
  
  - `@groot/core`: `POST /api/v1/settings` (`{ key, value, metadata? }`)
    creates a setting and answers 409 for a key that exists; `PUT` keeps its
    upsert semantics for saving. It writes through the new `KvStore.add(key,
    value, ttlMs?)`, an insert-only write in one statement that resolves false
    when a live entry holds the key.
  - `@groot/shell`: `useAppSettingsData()` is the data (settings, `get`, `save`,
    `create`, `remove`); `create` refuses a key the list holds without a
    request. `useSettingDraft(setting)` is one editor draft with `isDirty`,
    `serverChanged`, `discard()` and `parse()`: a refetch leaves a dirty draft
    alone, and `AppSettings` asks before leaving one. `useAppSettings()` keeps
    its shape on top of the two and is deprecated.

- [#165](https://github.com/AshikNesin/groot/pull/165) [`f44c850`](https://github.com/AshikNesin/groot/commit/f44c850f3f632ca54c01f6e265c643020ccfe4f8) Thanks [@AshikNesin](https://github.com/AshikNesin)! - feat(core): `KvStore.take` and `KvStore.claim`, single-statement consume and claim
  
  - **`take(key)`** deletes a live entry and returns its value in one
    `DELETE … RETURNING` (`undefined` when missing or expired). Of any number of
    concurrent `take`s of one key, exactly one gets the value.
  - **`claim(key, intervalMs)`** is one compare-and-set upsert that returns
    `true` for at most one caller per interval, across processes and Workers
    isolates. The value is the claim time in epoch ms; the row expires with the
    claim.
  - **Fix: passkey challenge replay.** Verification consumed a challenge with
    `has()` then `delete()`, so two concurrent verifications of one challenge
    could both pass. It now uses `take`.
  - `@groot/jobs`: the tick's housekeeping slot is claimed with `kv.claim`
    instead of a hand-written upsert on the `kv` table. The key and value format
    (`jobs:housekeeping:lastRunAt`, epoch ms) are unchanged, so existing rows
    keep working.

- [#165](https://github.com/AshikNesin/groot/pull/165) [`1abd148`](https://github.com/AshikNesin/groot/commit/1abd148fc59353dbc4b3f629af9449ec1eb25896) Thanks [@AshikNesin](https://github.com/AshikNesin)! - feat(core): one session module, `@groot/core/session`
  
  Starting a session (mint the JWT, shape the user, set the cookie) was spread
  over three services and two routers, and the user shape had drifted: passkey
  login returned the whole account row minus the password, `createdAt` and
  `updatedAt` included. Now:
  
  - **`startSession(c, account)`** mints the token, sets the `token` cookie and
    returns the body every sign-in route sends, `{ token, user }`, typed
    `SignInResponse` in `@groot/core/auth/auth.schema` (the wire type, next to
    `SessionUser`). `user` is exactly `{ id, email, name }` whatever record is
    passed. Password login and first-run setup answer as before; **passkey login
    now returns the same `user` shape** (no `createdAt`/`updatedAt`).
  - **`endSession(c)`** clears the cookie; **`requireSession`** is the session
    guard (cookie, else bearer; the account must still exist; sets
    `c.get("user")`). `sessionInvalid()` is private to the module, so only the
    guard can answer 401 `SESSION_INVALID`. `verifySessionToken(token)` checks a
    token outside HTTP.
  - The services return the account and the routes sign it in:
    `authService.authenticate()` and `authService.setupFirstUser()` return the
    user, and `passkeyService.authenticatePasskey()` replaces
    `verifyAuthentication()`. `authService.toPublicUser()` is new.
  - **Deprecated** (still working, removed in the next major):
    `jwtAuthMiddleware` (use `requireSession`); `generateToken`, `verifyToken`
    and `jwtExpiresInMs` in `utils/jwt.utils` (now `signSessionToken`,
    `verifySessionToken`, `sessionLifetimeMs`); `setAuthCookie`,
    `clearAuthCookie` and `extractAuthToken` in `utils/auth-cookie.utils`;
    `authService.login()`, `authService.createFirstUser()` and
    `passkeyService.verifyAuthentication()`, which still return
    `{ token, user }` without setting the cookie.
  - **Removed:** `sessionInvalid` from `utils/jwt.utils`. Lint rule R9 already
    allowed it only in the session guard, so no conforming caller used it.
  - Fix: the login comment no longer claims bcrypt hashes are upgraded;
    `verifyPassword` accepts only PBKDF2-SHA256.
  
  Apps: `apps/web/src/server/app.ts` guards the protected sub-app with
  `requireSession` from `@groot/core/session`.

- [#165](https://github.com/AshikNesin/groot/pull/165) [`f4022b4`](https://github.com/AshikNesin/groot/commit/f4022b454292fa768d71aea5efd1a496501dfc57) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Rate limits count in a `RateLimitStore` the runtime supplies, and the runtime says who the client is.
  
  - **Stores.** `rateLimit()` asks the app's store (`hit(key, rule)` → `{ allowed, limit?, remaining?, resetAt? }`). Two adapters ship: `memoryRateLimitStore()` in `@groot/core/rate-limit/store` and `cloudflareRateLimitStore(bindings)` in `@groot/core/rate-limit/cloudflare`, which uses each limiter's Workers Rate Limiting binding and memory for one that is not bound. Responses carry `RateLimit-Limit`, `RateLimit-Remaining` and `RateLimit-Reset` whenever the store reports them, and a 429 also `Retry-After`; the Cloudflare binding reports only allowed or not, so its responses carry none.
  - **Per app.** Each `createApp()` call gets counters of its own, so test apps no longer share one bucket per test file. `createApp({ rateLimitStore })` picks the store; without one, a binding on `c.env` wins as before, else memory.
  - **Client address.** `createApp({ clientAddress })` takes a `ClientAddressResolver` (`@groot/core/utils/client-ip`): `peerClientAddress(peer)` for Node (the socket peer, or the hop a `TRUSTED_PROXIES` proxy vouches for, as before) and `cloudflareClientAddress` for Workers. `clientIp(c)` reads it. Without one, core still reads @hono/node-server's socket, else `cf-connecting-ip`.
  - `AppEnv` variables gain `clientAddress` and `rateLimitStore`; `RateLimitOptions` gains `name`. The exported limiters (`authRateLimiter`, `storageRateLimiter`, `uploadRateLimiter`) are unchanged.
  
  To adopt in an app: pass `clientAddress: peerClientAddress((c) => getConnInfo(c).remote.address)` and `rateLimitStore: memoryRateLimitStore()` from `entry.node.ts`, and `clientAddress: cloudflareClientAddress` and `rateLimitStore: cloudflareRateLimitStore(bindings)` from `entry.worker.ts`, through `startWebApp()` (`WebRuntime` now picks both from `CreateAppOptions`).

- [#165](https://github.com/AshikNesin/groot/pull/165) [`494007f`](https://github.com/AshikNesin/groot/commit/494007f804a7ad3c83c2413b2222b1bc9d0b59ac) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A route declares its own body limit with `routeBodyLimit(bytes)` (`@groot/core/middlewares/body-limit.middleware`), and the app's 1 MB `/api/*` limit skips every request such a route matches, so the limit holds wherever the router is mounted. Storage uploads use it for their 100 MB limit, so `createApp()` no longer hard-codes `/api/v1/storage/files/upload`, and mounting the storage router elsewhere keeps large uploads working. Streamed bodies are still counted as they arrive. `CreateAppOptions.uploadPaths` still works but is deprecated: declare the limit on the route instead.

## 2.1.1

### Patch Changes

- [#154](https://github.com/AshikNesin/groot/pull/154) [`4acfa49`](https://github.com/AshikNesin/groot/commit/4acfa49e504c19534ade389a857f843f3b8ea5c9) Thanks [@AshikNesin](https://github.com/AshikNesin)! - chore(deps): take the latest compatible releases
  
  Vite+ 1.5 with Vitest 5.1, hono 4.13, jose 6.2.15, motion 14.10, Tailwind
  4.3.5, wrangler 4.158 and jsdom 31. `@earendil-works/pi-ai` stays at 1.4.0:
  1.5.0 drops `Type`, `TSchema` and `Static` from its `compat` entry, which
  `@groot/ai` imports.

- [#154](https://github.com/AshikNesin/groot/pull/154) [`4acfa49`](https://github.com/AshikNesin/groot/commit/4acfa49e504c19534ade389a857f843f3b8ea5c9) Thanks [@AshikNesin](https://github.com/AshikNesin)! - chore(deps): upgrade dependencies to the versions tiny-agents runs
  
  Every dependency groot shares with tiny-agents now matches its version, so a
  sync no longer conflicts on version ranges.
  
  - **Majors.** Vite+ 1.4 with Vitest 5, Sentry 11 (`@sentry/node`,
    `@sentry/cloudflare` and the build plugins), SimpleWebAuthn 14,
    better-sqlite3 13, jsdom 30, `@testing-library/jest-dom` 7,
    `@hookform/resolvers` 6, `@types/node` 26, changesets 3 (with
    `@changesets/changelog-github` 1) and `openai` 7.
  - **Minors and patches.** React 19.3, radix-ui 1.8, lucide-react 1.61, zod 4.6,
    TanStack Query 5.104, the CodeMirror pins, pi-ai 1.4 and the rest.
  - **Call sites.** Sentry 11 dropped `sendDefaultPii`; its `dataCollection`
    defaults already attach user info, cookies and headers, so both entries just
    drop the option. SimpleWebAuthn 14 renamed `AuthenticatorTransportFuture` to
    `AuthenticatorTransport`.
  - **Changesets 3** skips private packages unless asked, so
    `.changeset/config.json` sets `privatePackages: { version: true, tag: false }`
    to keep versioning the private kit packages (tags still come from the
    release workflow).

- [#154](https://github.com/AshikNesin/groot/pull/154) [`4acfa49`](https://github.com/AshikNesin/groot/commit/4acfa49e504c19534ade389a857f843f3b8ea5c9) Thanks [@AshikNesin](https://github.com/AshikNesin)! - feat(kit): upstream the kit fixes and features made first in tiny-agents
  
  - **`@groot/ui`: Fluid motion in the primitives.** New `@groot/ui/motion`
    entry (`spring` tiers, `useModalPresence`, `FluidHighlight`). `Dialog` and
    `AlertDialog` spring in and stay mounted through their exit; `DialogContent`
    gains `size` (`sm` 400px default, `md`, `lg`, `xl`) and `position`
    (`center` / `top`). `TabsList` slides its selected pill (or `line`
    underline) and shows a hover pill; `Tooltip` is an inverted chip that springs
    in and fades out, with a 200ms provider delay; `Select`, `DropdownMenu` and
    `Command` share one gliding row highlight; `CommandDialog` opens top-anchored
    at `lg`, and `Command` gains a `CommandFooter` of keyboard hints. Existing
    props are unchanged. Client tests should set
    `MotionGlobalConfig.skipAnimations = true` (see `tests/client/setup.ts`).
  - **`@groot/ui`: `Breadcrumbs`.** `<Breadcrumbs page={job.name}><Link to="/jobs">Jobs</Link></Breadcrumbs>`
    places the list items and separators, so a separator can't land inside an
    item. Storage (`@groot/shell`) and JobDetail (`@groot/jobs`) use it.
  - **`@groot/shell`: login returns to the page that asked for it.**
    `ProtectedRoute` passes the location to `/login`, and a successful password
    or passkey sign-in goes back there (in-app paths only) instead of `/`.
  - **`@groot/shell`: Inter is no longer imported by `index.css`.** Tailwind
    inlined that `@import` before Vite saw it, so the font files were never
    emitted and production served `index.html` in their place. Import it from
    your client entry instead: `import "@fontsource-variable/inter";` before
    `import "@groot/shell/index.css";`.
  - **`@groot/shell`: fixes.** Auth pages use `min-h-dvh`; the dev demo
    credentials have a space after the label; the page scrollbar follows the
    theme; Storage's icon buttons have accessible names, its select column has a
    screen-reader header, folders show `-` for Modified instead of the epoch,
    folder names have readable contrast, and viewing a UTF-8 text file no longer
    shows mojibake. The row buttons' names include the file name, so an e2e
    locator like `getByRole("cell", { name })` needs `exact: true`. The passkey card title is a level-2 heading.
  - **`@groot/jobs`: accessible state filter.** The overflow state menu sits
    beside the tab list (a tablist may only hold tabs) and has a label.
  - **`@groot/core`: fixes.** Storage downloads of `text/*` with no charset are
    served as `charset=utf-8`. Login re-hashes a password stored with an older
    PBKDF2 iteration count (`needsRehash`).
  - **App: missing build files 404.** The Node SPA fallback answers a request for
    a missing asset (`/assets/*`, common static extensions) with a 404 instead of
    `index.html`, and the client reloads once when a lazy chunk fails to load
    after a deploy.

- [#155](https://github.com/AshikNesin/groot/pull/155) [`bd42693`](https://github.com/AshikNesin/groot/commit/bd426933e3274957888307f580b9949aa9ca6ffb) Thanks [@AshikNesin](https://github.com/AshikNesin)! - chore(deps): `@types/better-sqlite3` 9
  
  The type definitions for better-sqlite3 13 (the runtime moved in the previous
  upgrade); no source change was needed.

- [#156](https://github.com/AshikNesin/groot/pull/156) [`6e83765`](https://github.com/AshikNesin/groot/commit/6e83765462d2d7cab627c572fc20092f073859ba) Thanks [@AshikNesin](https://github.com/AshikNesin)! - chore(deps): `@cloudflare/workers-types` 5
  
  The v5 typings declare R2's `list({ include })`, so the R2 adapter types its
  list options as `R2ListOptions` instead of relying on an untyped object.

## 2.1.0

### Minor Changes

- [#149](https://github.com/AshikNesin/groot/pull/149) [`0bbf92f`](https://github.com/AshikNesin/groot/commit/0bbf92f21c56d4f7c8a0a874782a6787b8b83f53) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Add first-run setup: create the first user from the browser at `/setup`.

  `@groot/core` adds `GET /api/v1/auth/setup` (`{ needsSetup }`) and
  `POST /api/v1/auth/setup`, which creates the first account and signs it in
  (cookie + token, like login). It answers 403 once any user exists and is
  rate-limited like login. The service gains `hasAnyUser()` and
  `createFirstUser()`; the schema exports `SetupStatus`.

  `@groot/shell` adds the `Setup` page (`@groot/shell/pages/auth/Setup`), the
  `useSetupStatus()` hook and the store's `setup()` action. `Login` redirects to
  `/setup` while no user exists, and `Setup` redirects to `/login` once one
  does. Apps mount it with `<Route path="/setup" element={<Setup />} />`.

- [#151](https://github.com/AshikNesin/groot/pull/151) [`1faa763`](https://github.com/AshikNesin/groot/commit/1faa7639c5a63dbb75f53b7006b9d551d78f845c) Thanks [@exe-dev-github-integration](https://github.com/apps/exe-dev-github-integration)! - Upstreamed from tiny-agents: the session guard and client-address fixes.

  - **Session guard.** `jwtAuthMiddleware` now looks up the account behind a valid token. A token for a deleted account gets a 401 coded `SESSION_INVALID` (`sessionInvalid()` in `@groot/core/utils/jwt.utils`, `ErrorCode.SESSION_INVALID`). Before, a removed user's token kept working until it expired. The shell's `apiClient.onUnauthorized` now fires only on that code, so a wrong password or another 401 no longer signs the user out. `ApiError` gains `fromServer`.
  - **Client address.** `clientIp()` now keys on the socket peer. It trusts `X-Forwarded-For` only when the peer is in the new `TRUSTED_PROXIES` (IPv4 and IPv6 addresses or CIDR ranges; unset means loopback and the private ranges, including `fc00::/7`; `none` means no proxy). Before, any client could rotate `X-Forwarded-For` to get past the login rate limit. On Workers, `cf-connecting-ip` is still the client. The rate limiter keys an IPv6 client by its /64. An entry with host bits set (`10.0.0.1/8`) fails at boot.

## 2.0.0

### Major Changes

- [`df27e7b`](https://github.com/AshikNesin/groot/commit/df27e7b99478ad44ee400f69ebd523d23a1ff404) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Dead surface removed.

  - **Breaking:** the `@groot/core/auth`, `@groot/core/passkey` and `@groot/core/settings` entrypoints (barrel re-exports) are removed; nothing imported them. Import the modules directly: `@groot/core/auth/auth.routes`, `@groot/core/passkey/passkey.service`, `@groot/core/settings/app-settings.schema`, etc.
  - **Breaking:** `created()` is removed from `@groot/core/utils/api-response.utils`; use `ok(c, data, 201)`.
  - **Breaking:** the `NewUser`, `NewPasskey` and `KvRow` type aliases are removed from `@groot/core/database/schema` (no readers); use `typeof users.$inferInsert` and friends where needed.
  - `parseParams` and the `Middleware` type stay: the storage routes validate folder params with `parseParams`, and downstream apps type middleware with `Middleware`.

- [`e0a63a9`](https://github.com/AshikNesin/groot/commit/e0a63a9b46d73c1eaadee94280c12fc5f2c5b014) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The env schema holds only what is read through the validated `env`.

### Patch Changes

- [#212](https://github.com/AshikNesin/tiny-agents/pull/212) [`dfca2ee`](https://github.com/AshikNesin/tiny-agents/commit/dfca2ee485c4928fa911174e2a9ee613a2c4ca3f) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Synced groot 3.1 (b1661dd).
  
  - **Command palette.** The ⌘K palette is now groot's Fluid command menu (`@groot/ui/command-menu`), with tabs per group and keyboard shortcuts. tiny-agents still passes `commandBuiltIns={false}`, so its own Navigation, Theme and Account groups appear once.
  - **Session guard and client address.** The fixes upstreamed from tiny-agents now come back from groot, so the next sync has nothing to merge in these files. The shell declares the `SESSION_INVALID` literal itself instead of importing a type from core. On Workers, `clientIp()` falls back to `cf-connecting-ip`.
  - **Kept local.** tiny-agents' versions and changelogs, its CI gates, its first-run setup page (`min-dvh`), its login page and its client docs stay as they were.

## 2.0.0

### Major Changes

- [#186](https://github.com/AshikNesin/tiny-agents/pull/186) [`f598340`](https://github.com/AshikNesin/tiny-agents/commit/f598340325e146ab91cc988b4a85ca01ee134ae6) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Remove the Cloudflare Workers adapters. tiny-agents runs on Node only, so
  `@groot/core/database/d1` (`migrateD1`, `splitStatements`),
  `@groot/core/storage/r2` and the `r2Storage` export of `@groot/core/storage`
  are gone. Use `@groot/core/database/node` and `localStorage` from
  `@groot/core/storage/node`. Both files are listed in `additional_exclusions`,
  so `pnpm groot:sync` never restores them.

### Minor Changes

- [#192](https://github.com/AshikNesin/tiny-agents/pull/192) [`b824aec`](https://github.com/AshikNesin/tiny-agents/commit/b824aeca84a0f3ae967d3612c1f394d694f3bea7) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The client signs the owner out only when the session guard rejects the
  session, never on a credential failure.
  
  - `@groot/core`: the session guard (`jwtAuthMiddleware` and `verifyToken`)
    answers a missing, invalid or expired token with a 401 coded
    `SESSION_INVALID` (`ErrorCode.SESSION_INVALID`, thrown by the new
    `sessionInvalid()` in `utils/jwt.utils`). Before, it was coded
    `UNAUTHORIZED`. Every other 401, such as a wrong password, an unknown
    passkey or a missing admin key, keeps `UNAUTHORIZED`.
  - `@groot/shell`: `apiClient.onUnauthorized` handlers run only for a
    `SESSION_INVALID` response, not for every 401. A login form or step-up
    dialog that gets a plain 401 shows the server's message and the owner stays
    signed in. `UnauthorizedEvent` is unchanged.
  - `@groot/web`: a refused vault step-up (wrong password or unknown passkey)
    answers 401 with the server's message. The route no longer converts core's
    401 to 403 by hand.

### Patch Changes

- [#190](https://github.com/AshikNesin/tiny-agents/pull/190) [`74eddfe`](https://github.com/AshikNesin/tiny-agents/commit/74eddfec119010ff3d63e04ede952e058101587b) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Comments in `@groot/core` (env, bootstrap, storage adapter), the `@groot/jobs` "no job handlers registered" log line and the setup script's deploy hint no longer describe the deleted Workers target, `@groot/ai` or a `startWebApp()` that does not exist.

- [#203](https://github.com/AshikNesin/tiny-agents/pull/203) [`2987d1a`](https://github.com/AshikNesin/tiny-agents/commit/2987d1ab228b638bf08f7f792b9fa6d5f8eae667) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Rate limits and request logs key on the client's real address. A client could
  send a new `X-Forwarded-For` value on each sign-in attempt to get a fresh
  rate-limit bucket and guess passwords without limit.
  
  - `clientIp()` returns the socket peer. It reads `X-Forwarded-For` only when
    the peer is a trusted proxy, and then takes the rightmost hop that is not
    one. It no longer reads `CF-Connecting-IP` or `X-Real-IP`.
  - `TRUSTED_PROXIES` (env) and `config.trustedProxies` list the trusted
    proxies: IPv4 addresses or ranges and IPv6 addresses. Unset trusts
    loopback and the private networks (`127.0.0.0/8`, `10.0.0.0/8`,
    `172.16.0.0/12`, `192.168.0.0/16`, `::1`). A list replaces that default,
    and `none` trusts no proxy.

- [#206](https://github.com/AshikNesin/tiny-agents/pull/206) [`af45885`](https://github.com/AshikNesin/tiny-agents/commit/af4588573840d89af0ff193d302fe6272a8c90f0) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Rate limits count an IPv6 client by its /64, and `TRUSTED_PROXIES` accepts
  IPv6 ranges. An IPv6 host usually holds a whole /64, so a client could pick a
  new address in it for each sign-in attempt and get a fresh rate-limit bucket.
  
  - The rate limiters key an IPv6 client by its /64. An IPv4 client, including
    one in IPv4-mapped IPv6 form, keeps its own address as the key.
  - `TRUSTED_PROXIES` (env) and `config.trustedProxies` accept IPv6 ranges such
    as `fd00::/8`. The default adds `fc00::/7` (unique local addresses), so a
    proxy on a private IPv6 network is trusted without setup.
  - A `TRUSTED_PROXIES` range with bits set past its prefix stops the boot with
    an error that names the entry, for example `10.0.0.1/8` or
    `::ffff:10.0.0.0/8` (which would mean `::/8`). Write the range's first
    address, and IPv4 ranges in IPv4 form.

- [#193](https://github.com/AshikNesin/tiny-agents/pull/193) [`4bd27ac`](https://github.com/AshikNesin/tiny-agents/commit/4bd27ac3c83f67f4b4ad8d757f08248ea3333160) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The session guard (`jwtAuthMiddleware`) now looks up the token's account and
  answers 401 `SESSION_INVALID` when it no longer exists, so the client signs
  out. It sets `c.get("user")` from that account. Before, a signed token was
  enough, so a guest the owner removed kept a working session until the token
  expired, and tiny-agents treated that account (no `guests` row) as the owner.

## 1.2.0

### Minor Changes

- [#139](https://github.com/AshikNesin/tiny-agents/pull/139) [`ea8011c`](https://github.com/AshikNesin/tiny-agents/commit/ea8011cae6f77836511661722567a1c72f21f9e8) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Add first-run setup: create the first user from the browser at `/setup`.
  
  `@groot/core` adds `GET /api/v1/auth/setup` (`{ needsSetup }`) and
  `POST /api/v1/auth/setup`, which creates the first account and signs it in
  (cookie + token, like login). It answers 403 once any user exists and is
  rate-limited like login. The service gains `hasAnyUser()` and
  `createFirstUser()`; the schema exports `SetupStatus`.
  
  `@groot/shell` adds the `Setup` page (`@groot/shell/pages/auth/Setup`), the
  `useSetupStatus()` hook and the store's `setup()` action. `Login` redirects to
  `/setup` while no user exists, and `Setup` redirects to `/login` once one
  does. Apps mount it with `<Route path="/setup" element={<Setup />} />`.

## 1.1.0

### Minor Changes

- [#104](https://github.com/AshikNesin/tiny-agents/pull/104) [`0826ecb`](https://github.com/AshikNesin/tiny-agents/commit/0826ecbc3ea7c3e68fa93bb00648688d53cb0b81) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Move to groot 3.0: Hono instead of Express, Drizzle on SQLite instead of
  Prisma, a table-backed job queue instead of honker, code config instead of
  config.yml and varlock. tiny-agents stays on Node (Chromium, ssh2 and the
  pi-durable store run in-process).
  
  - **Your data moves over on the first boot.** A database from the Prisma
    build is renamed to `app.db.prisma-backup-<time>` and every row is copied
    into the new layout: users, passkeys, bots, past chats, skills, connections,
    messages, tasks, vault items and audit events, uploads, routines and runs,
    memories, the notification log, and key-value settings (local vault
    secrets, SSH host keys, app and notification settings). Routines re-arm
    their next run on boot.
  - **Existing passwords keep working.** A bcrypt hash from the old build is
    accepted once and replaced with a PBKDF2 hash on that sign-in. Vault
    step-up accepts both.
  - **Uploads persist across redeploys.** They now live beside the database
    (`/app/data/uploads` with the current volume) instead of `./local/uploads`
    in the container; files still in the old folder are copied over.
  - The groot 3.0 UI refresh comes along: one control height scale, rounder
    surfaces, toasts that follow dark mode, CodeMirror on the theme tokens, and
    the warm palette now lives in the shell (app.css keeps only chat tokens).
  - Fixes found on the way: a bot edit that only changed its skills or
    connections returned 500 under Drizzle; the login page showed the raw error
    instead of "Invalid email or password" with the fetch client; a server
    error message without a code (the terminal's, for one) was replaced by the
    generic fallback. `ApiError` now carries `fromServer` to tell the two apart.

- [`f68af60`](https://github.com/AshikNesin/tiny-agents/commit/f68af60207a704ffc54b797ddb06b19f3403c842) Thanks [@AshikNesin](https://github.com/AshikNesin)! - `createApp({ openCorsPaths })` serves public endpoints to any website without credentials (`Access-Control-Allow-Origin: *`), bypassing the app's credentialed CORS allow-list for just those paths. Use it for embeddable widgets and tracking endpoints that customer sites call from their own origin; previously the global middleware answered their preflights first, so setting `CORS_ALLOWED_ORIGINS` silently broke them.
  
  Exact paths or a `prefix*` (`openCorsPaths: ["/api/track", "/widget/*"]`). Unset, nothing changes.

- [#60](https://github.com/AshikNesin/tiny-agents/pull/60) [`371f766`](https://github.com/AshikNesin/tiny-agents/commit/371f766487b4800ad9c228326012f471822ebf94) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Push notifications via Pushover (issue [#57](https://github.com/AshikNesin/tiny-agents/issues/57)). `@groot/core/notification` replaces the `send-push-notification` wrapper with a small fetch client (`pushover.ts`) behind a channel port (`notifier.ts`) and a `NotificationService` whose `notify()` never blocks or throws: per-event switches, dedupe backed by the new `NotificationLog` table (so replays after a restart stay quiet), coalescing with cancel-on-resolve, quiet hours with a digest, throttling (30/h, 5/min per bot) with one "suppressed" summary, retries for transient failures only, and the 429/invalid-credentials channel states. Free text is scrubbed (`scrub.ts`: links, registered redactors, secret-looking runs, length caps). Settings live in the `notifications` app setting; `/api/v1/notifications` serves status, settings, a test send, re-validation and the log, and Settings gains a Notifications tab (`@groot/shell`). The agent's `WaitTracker` reports each waiting call (`onTransition`, with the tool and a preview) and `AgentRuntime.onWait` exposes it. App side: approvals, questions (plus one reminder), failed and long replies while the chat is closed, and routine results, misses and pauses push with deep links (`/chats/:botId?focus=approval:<task>` scrolls to the card); the startup ping becomes a silent `system.started`. Vault approvals name the item and target host, credential requests push to `/vault/requests/:task` and expire with the request, the vault's reveal/delete/refused-fill alerts become the locked `vault.alert` security event, and the vault's secret redactor scrubs every push (`WaitInfo` gains `subject` and `expiresAt`).

- [`f68af60`](https://github.com/AshikNesin/tiny-agents/commit/f68af60207a704ffc54b797ddb06b19f3403c842) Thanks [@AshikNesin](https://github.com/AshikNesin)! - `createApp({ uploadPaths })` lets multipart endpoints that enforce their own size caps skip the JSON body limit (1 MB by default) on `/api/*`. Previously only groot's storage upload was exempt, so an app's own upload endpoint (a feedback form with screenshots and recordings, say) was cut off at 1 MB.
  
  Exact paths or a `prefix*` (`uploadPaths: ["/api/v1/feedback"]`). The storage upload stays exempt; unset, nothing changes.

### Patch Changes

- [`8af6c00`](https://github.com/AshikNesin/tiny-agents/commit/8af6c000505b5cc575993db964318ae25f439086) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Browser live view: serve frames over SSE instead of MJPEG. multipart/
  x-mixed-replace in an <img> does not survive reverse proxies — Cloudflare
  (in front of the production deploy) buffers or reshapes it and the panel
  stays black even though the browser session is healthy. The live route now
  emits `event: frame` SSE messages (base64 JPEG) — the same transport the
  chat feed already streams through — and BrowserPanel paints each frame
  into the viewport <img> as a blob URL. Verified end-to-end against the
  sandbox VM chromium: first frame ~56ms after connect.

- [#25](https://github.com/AshikNesin/tiny-agents/pull/25) [`5bc76f2`](https://github.com/AshikNesin/tiny-agents/commit/5bc76f2e8a00227cc331067a8b4ed825fb1af8bf) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Browser as a first-class bot capability (issue [#24](https://github.com/AshikNesin/tiny-agents/issues/24)): a `browser` toolkit
  with seven gated tools (`browser_navigate`, `browser_snapshot`,
  `browser_click`, `browser_type`, `browser_press_key`, `browser_scroll`,
  `browser_screenshot`) driving one Chromium persistent context per bot
  profile (in-process Playwright, no debug port). The web app gains
  `/bots/:id/browser` routes: an MJPEG live view over a plain streaming
  response (JWT-cookie `<img>`, no WebSocket), a POST input channel that
  injects mouse/key events through the same CDP session the agent uses, a
  driver flag for takeover (action tools wait while the human drives; a
  masked secret field sends keystrokes straight into the page so values
  never enter model context, logs, or the transcript), and a profile-reset
  endpoint. Client: BrowserPanel docked beside the chat with live view,
  driver badge, take-control/release, and the masked field. `@groot/core`:
  the compression filter now also skips `multipart/x-mixed-replace` so the
  MJPEG stream is never buffered.

- [#51](https://github.com/AshikNesin/tiny-agents/pull/51) [`f1e3914`](https://github.com/AshikNesin/tiny-agents/commit/f1e39146a6cd72b104b41a905080fea52a9a340c) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Bump dependencies, including `@earendil-works/pi-durable`, `pi-ai`, and `chord` to 1.4.0. Document definitions pass `checkpointWhen: () => false` so ordinary changes stay deltas. Sentry 11, files-sdk 3, and SimpleWebAuthn 14 needed small call-site updates.

- [`f68af60`](https://github.com/AshikNesin/tiny-agents/commit/f68af60207a704ffc54b797ddb06b19f3403c842) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Fixes from the 404less onboarding review:
  
  - `renameFile` onto its own path no longer deletes the file (it 404s for a missing source, otherwise no-ops).
  - Only the multipart upload route skips the global JSON body limit; the other storage routes keep it.
  - Downloads of HTML/SVG/XML/JS are served as attachments, and every download sends `X-Content-Type-Options: nosniff`, so an uploaded file cannot run script on the app origin.
  - Uploaded file names containing `/` are rejected.
  - `getContentType` no longer resolves `Object.prototype` members (`report.constructor`).
  - `listKeys` rejects limits below 1 instead of returning a silently truncated page.
  - The kv store's prefix match is case-sensitive (`clear("user:")` no longer deletes `User:1`).
  - `parseForm` answers a malformed form body with 400 instead of 500; `verifyPassword` returns `false` for malformed stored hashes instead of throwing.
  - Passkey names are trimmed, so whitespace-only names are rejected.
  - Local (Node) storage writes through a temp file and renames it over the target, so an interrupted overwrite keeps the previous object.

- [#59](https://github.com/AshikNesin/tiny-agents/pull/59) [`9029da7`](https://github.com/AshikNesin/tiny-agents/commit/9029da718a59d989f03a27e9a581d81244cf6698) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Add the vault (issue [#56](https://github.com/AshikNesin/tiny-agents/issues/56)): bots use the owner's logins, cards, one-time codes and API keys by handle, and the model never sees a value. The agent package gains the `VaultBroker` port and `SecretValue`, a process-wide `secretRedactor` that scrubs every gated tool result and the transcript view, gate plans for tools (`withGatePlan`: refuse, ask regardless of permission, add to the card, offer a "for this chat" grant kept in the new `tiny.grants` document, expire the approval), expiring owner waits, the `vault` toolkit (`vault_list`), `browser_fill_secret`, `browser_enter_code` and `request_credentials` in the browser toolkit (with an in-page origin check and a login/payment form classifier), `http_request` in the web toolkit, and `secrets: [{handle, env}]` on `run_command`: values over stdin into env vars for one command, every use approved, the command confined in a locked-down systemd unit to its items' hosts. `SANDBOX_EGRESS_ALLOWLIST` confines every sandbox command to an outbound allowlist. `AgentRuntime.decideApproval` takes `{ grant }`, and `credentialRequest` / `settleCredentialRequest` answer credential requests; new chat tool statuses are `awaiting_credentials` and `expired`. Core's logger and Sentry run every message through a scrubber the app can register (`setScrubber`). The schema adds `VaultItem`, `VaultAuditEvent` and `Connection.secretRef`. The app ships 1Password Connect and local backends, the Vault page with step-up, credential request sheets, and vault approval cards; see docs/features/vault.md.

## 1.0.0

### Major Changes

- [#133](https://github.com/AshikNesin/groot/pull/133) [`c1fdac9`](https://github.com/AshikNesin/groot/commit/c1fdac9cc529d7292d9694b79b9b1fbc48df766a) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Rebuild the server on Hono + Drizzle (SQLite only) so the same app runs on Node and on the Cloudflare Workers free plan.

  **Breaking changes**

  - **HTTP layer:** Express is gone. Routers are plain `new Hono<AppEnv>()`; handlers return `ok(c, data, status?)` / `noContent(c)` (`@groot/core/utils/api-response.utils`) and read input with `await parseBody(c, schema)`, `parseQuery(c, schema)`, `parseId(c.req.param("id"))`, `requireUser(c)`. `createRouter`, `handle`, `createServer`, `setupSpaFallback`, `setupErrorHandling`, `startServer` and the Express-typed middlewares no longer exist; use `createApp({ routes })` from `@groot/core/app` and the runtime entries `apps/web/src/server/entry.node.ts` / `entry.worker.ts`.
  - **Database:** Prisma and PostgreSQL support are removed. The schema is Drizzle TypeScript (`packages/core/src/database/schema.ts`, `packages/jobs/src/server/schema.ts`, `apps/web/src/server/db/schema.ts`), `db` comes from `@groot/core/database` and is set by `bootstrap()`, migrations are generated with `pnpm db:generate` into `apps/web/drizzle/` and applied on boot (Node) or with `pnpm db:migrate:worker` (D1). Table and column names changed (`users`, `passkeys`, `todos`, `kv`, `jobs`, `job_schedules`, `job_logs`, snake_case columns): existing databases need a fresh migration or a one-off data copy.
  - **Jobs:** pg-boss and honker are replaced by a table-backed queue. `JobQueueAdapter`, `initJobQueue`, `getJobQueue`, the adapter subpaths, `controller` and `error-handler` are removed. Jobs are `Job` rows with camelCase fields (`runAt`, `startedAt`, `completedAt`, `retryLimit`, `retryCount`, `retryDelay`, `output`, `error`, `singletonKey`) and five states (`created`, `active`, `completed`, `failed`, `cancelled`). Handlers receive `{ id, name, data, attempt, logger }` and may return an output value. Schedules are one per job name (no `key`). `runTick()` drives the queue: polled on Node (`startWorkers()`), cron trigger on Workers, and inline after `addJob()`.
  - **Config and env:** `config.yml`, the YAML loader and varlock are removed. Configuration is `defineConfig()` in `apps/web/src/server/config.ts` on top of `defaultConfig(env)` (`@groot/core/config`); environment variables are validated by the Zod schema in `@groot/core/env` and documented in `.env.example`. Development needs no `.env`; production requires `JWT_SECRET_KEY`, `ADMIN_AUTH_KEY`, `ORIGIN` and `RP_ID`.
  - **Auth:** passwords are hashed with PBKDF2-SHA256 (WebCrypto) instead of bcrypt, JWTs are issued with `jose`. Existing bcrypt hashes are not accepted; users must reset their passwords.
  - **KV:** Keyv is replaced by the `kv` table (`kv`, `createNamespaceKv`, `purgeExpiredKv` in `@groot/core/kv`) with a slightly different API (`list(prefix)`, `clear(prefix)`).
  - **Logger:** pino is replaced by a small structured logger with the same call shape (`logger.info(data, msg)`, `.child()`); `createRequestLogger` now takes a plain descriptor and request context lives in `@groot/core/context`.
  - **Storage:** the files-sdk adapter is injected through `bootstrap({ storage })`: `localStorage()` on Node, `r2Storage(env.STORAGE)` on Workers. `STORAGE_DRIVER` and the bundled S3 adapter are gone (pass `files-sdk/s3` yourself if you need it).
  - **Build output:** the client builds to `dist/client` and the Node bundle to `dist/server/bundle.js`; `pnpm start` migrates on boot (no `prestart`).

  **New**

  - Cloudflare Workers target: `wrangler.jsonc` (D1, R2, Static Assets, one cron trigger), `pnpm dev:worker`, `pnpm check:worker`, `pnpm deploy:worker`, `docs/guides/deploy-cloudflare.md`.
  - Zero-config local development (`pnpm dev` with no `.env`), `pnpm db:studio`, `pnpm db:seed`.

### Minor Changes

- [#139](https://github.com/AshikNesin/groot/pull/139) [`b89d44b`](https://github.com/AshikNesin/groot/commit/b89d44b150dea6c256cf1c8331f5d5792d0ffd4d) Thanks [@AshikNesin](https://github.com/AshikNesin)! - **Production state defaults to one `/data` volume.** With `NODE_ENV=production` and no `DATABASE_URL`, the Node runtime now opens `file:/data/prod.db` (`defaultDatabaseUrl()` in `@groot/core/env`; development keeps `file:./data/dev.db`). Before, production silently fell back to `./data/dev.db` inside the app directory. Set `DATABASE_URL` to keep an existing path.

  `bootstrap({ storage })` also accepts a factory that receives the validated env, and `uploadsRoot(env)` (`@groot/core/storage/node`) puts production uploads in `/data/uploads` (next to the database), so the Node entry no longer writes them to `./local/uploads` under the app directory, where a redeploy wipes them. `UPLOADS_DIR` overrides the location. Move existing files into the new folder if you used local uploads in production.

- [#135](https://github.com/AshikNesin/groot/pull/135) [`6002a46`](https://github.com/AshikNesin/groot/commit/6002a46dabe53ab067472cfa03862d18e1d9fcdc) Thanks [@AshikNesin](https://github.com/AshikNesin)! - **@groot/shell:** the API client is now plain `fetch`; axios is gone. `apiClient.client` (the axios instance) no longer exists, and failed requests throw `ApiError` (`status`, `code`, `details`, `url`) instead of an axios error. `error.message` still carries the server's message.

  **@groot/core:** `migrateD1()` applies Drizzle's generated SQL migrations to a D1 database from inside the Worker (wrangler-compatible `d1_migrations` bookkeeping), so the Workers entry migrates on its first request and `wrangler deploy` is the whole deploy. `pnpm db:generate` now also writes `apps/web/drizzle/index.ts`, the list the Worker imports. The unused `send-push-notification` dependency is dropped.

### Patch Changes

- [#134](https://github.com/AshikNesin/groot/pull/134) [`1ae96c1`](https://github.com/AshikNesin/groot/commit/1ae96c1e85afd0c0d2562958589b2ee2f08bacf8) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Malformed passkey attestation or assertion data now returns 400/401 with the verifier's message instead of a 500.

## 0.10.3

### Patch Changes

- [`2c06f72`](https://github.com/AshikNesin/groot/commit/2c06f72266b4edf9a9eaa35a1ad3814155d6d730) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Rate-limit login attempts and compare admin keys in constant time.

- [`ae93587`](https://github.com/AshikNesin/groot/commit/ae93587bec63fcdab1f0885e92ff7b990294802d) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Add an optional `readiness` probe to `createServer` so apps can gate /health and /ready on async boot work (e.g. an agent store resuming after restart).

- [`9afae1d`](https://github.com/AshikNesin/groot/commit/9afae1d6d901ed02f0b3c82ddcd6c781229ca636) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Remove Doppler from secrets management. Secrets resolve from real
  environment variables only (hosting platform env vars or a git-ignored
  .env file): drop the @varlock/doppler-plugin, the DOPPLER_TOKEN item and
  all doppler() resolvers from .env.schema — production secrets that are
  unset now fail validation with a clear message instead of a Doppler auth
  error. Setup script and docs updated to match.

- [`84f82a9`](https://github.com/AshikNesin/groot/commit/84f82a9ec4c54aab0b005c495f7bd14b4d46b9db) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Skip compression for server-sent event responses so streaming stays immediate.

## 0.10.2

### Patch Changes

- [#126](https://github.com/AshikNesin/groot/pull/126) [`09fea32`](https://github.com/AshikNesin/groot/pull/126) [`09fea322f9fa0c12397d8dccbc88638612dd99ca`](https://github.com/AshikNesin/groot/commit/09fea322f9fa0c12397d8dccbc88638612dd99ca) Thanks [@exe-dev-github-integration](https://github.com/apps/exe-dev-github-integration)! - Make migration ownership checkable: add `pnpm check:schema` (SQLite honker diff and Postgres pg-boss containment), a boot-time provider assertion in `@groot/core` that fails fast when the generated Prisma client's engine contradicts `DATABASE_URL`, and remove the dead `DATABASE_ENGINE` selectors in favor of `DATABASE_URL` plus `pnpm prisma generate`.

## 0.10.1

### Patch Changes

- [`81cfc6d`](https://github.com/AshikNesin/groot/commit/81cfc6d9797f3d51d6b79555ac933d1eebacb83a) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Upgrade Prisma ORM from 7.8.0 to 7.10.0 (prisma CLI, @prisma/client, @prisma/adapter-pg, @prisma/adapter-better-sqlite3)

  7.9/7.10 are fix-and-feature releases within the 7.x line — no code changes were required (schema, prisma.config.ts, driver-adapter wiring, and generated-client imports all unchanged). Notable fixes that land with the bump: unique-constraint violations from nested writes now report the right `modelName` (P2002) including `@@map`/`@@schema` models, batched `findUniqueOrThrow()` misses correctly reject with P2025, parameter-chunked statements execute atomically with rollback, `@prisma/adapter-better-sqlite3` maps the full `SQLITE_BUSY` family to typed errors, and `@prisma/adapter-pg` preserves constraint names in P2002 errors. Also relevant to this repo: the `prisma generate` opt-in agent-skills prompt is skipped in npm lifecycle scripts (this repo generates via `postinstall`), and the transitive `fast-uri` audit advisory is patched.

  `pnpm-workspace.yaml` adds a one-line `trustPolicyExclude` for `prisma@7.10.0`: that release was published without an npm provenance attestation after a broken publish-token incident on Prisma's side (see the `7.10.0-integration-fix-prisma-publish-token` dist-tag), which trips this repo's `trustPolicy: no-downgrade` guard. Verified benign — official `latest` tag, matching git tag and release notes, registry signatures intact — and scoped to that exact version so the exclusion dies with the next release.

- [`bb4e94d`](https://github.com/AshikNesin/groot/commit/bb4e94d544ce23d4e8fe35411ff2fcc72bec4c3c) Thanks [@AshikNesin](https://github.com/AshikNesin)! - fix(settings): session-authorize app settings writes — the UI write path was dead code

  `PUT`/`DELETE /api/v1/settings/:key` required an `x-admin-auth-key` header that the browser client never sends, so every signed-in user clicking "Add Setting", "Save changes", or "Delete" received a 401 — and the axios 401 interceptor then cleared their session and bounced them to `/login`. Writes are now authorized by the session (the router already mounts behind `jwtAuthMiddleware`), matching the settings UI that has always shipped. The admin key remains reserved for machine endpoints (`POST`/`GET /auth/users`).

  Covered by an e2e round trip: create → edit description + JSON → save → full reload → persisted → delete via confirm dialog.

- [`9477a61`](https://github.com/AshikNesin/groot/commit/9477a61b24c2f2d722ceb476cba652c34af96acb) Thanks [@AshikNesin](https://github.com/AshikNesin)! - fix(storage): prune emptied directories after folder delete on the local driver

  `deleteFolder` removed every object under the prefix, but the fs adapter leaves the now-empty directories on disk — `local/uploads` accumulated empty husks forever. Invisible in the UI (listings are file-driven) but a real disk leak; S3 has no on-disk directories so it was unaffected. The service now walks the deleted prefix bottom-up after the batch delete and `rmdir`s emptied directories, with a containment guard so a crafted folder path can never escape the uploads root.

  The uploads root moved to a shared `LOCAL_UPLOADS_ROOT` constant (`storage/files.ts`) so the adapter config and the prune can't drift apart. Regression-locked by unit tests (nested folder prune, trailing-slash validation) and an on-disk assertion in the storage e2e folder-lifecycle test.

## 0.10.0

### Minor Changes

- [`9e5602a`](https://github.com/AshikNesin/groot/commit/9e5602a68d11df36357165df982f71cb8d6c2a79) Thanks [@AshikNesin](https://github.com/AshikNesin)! - feat: restore child-project primitives removed by the v2.6.0 dead-code audit

  The v2.6.0 simplification pass verified "zero importers" via the in-repo
  import graph — the right bar for app code, the wrong bar for a boilerplate's
  shipped surface. Child projects (nesins-finance being the reference fork)
  consumed these within months of forking, and their removal forces every
  consumer to vendor copies that then drift. Restored on proven child-project
  demand:

  - `@groot/ui`: `alert`, `select`, `pagination`, `tooltip` primitives and
    barrel exports (select alone had 30 importers in the first child project).
    The barrel now documents that this package is the component kit shipped to
    child projects — absence of in-repo importers is not dead code.
  - `@groot/core/logger`: `logPerformance` (duration-escalating performance
    record) and the breadcrumb subsystem (`addBreadcrumb` /
    `getBreadcrumbs` / `clearBreadcrumbs`, context wiring, `buildErrorContext`
    attachment) — used by child projects' job and ingestion instrumentation.
  - `@groot/core/storage`: `copyFile` (404-guarded object duplication for
    workflow/template-style derived files).

  `@groot/jobs` worker now emits a `logPerformance` record per completed/failed
  job (real in-repo consumer; slow jobs escalate to `warn` at >5s), and each
  restored surface ships with tests: breadcrumbs (context isolation, 50-cap),
  logPerformance (level escalation, record shape), copyFile (happy path, 404,
  independence), and Alert/Select/Pagination/Tooltip component tests.

  Not restored (no child-project demand, pure aliases): `createLogger` (use
  `logger.child`), `parseLimit`, the storage DTO type aliases, and the 16
  date helpers removed from `@groot/shell/lib/date.utils`.

## 0.9.0

### Minor Changes

- [`18e3200`](https://github.com/AshikNesin/groot/commit/18e3200e3a34db550672c49aa2c5683a4f261b11) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Codebase simplification pass — dead code, duplication, API surface

  Audit-driven cleanup, no behavior changes. Verified green across every layer: typecheck, lint, 211 unit tests, full build, 6 e2e tests. All removals were verified to have zero real consumers via import-graph resolution.

  Dead code (~1,300 LOC across 22 files):

  - date/shell lib helpers with zero callers (25→9 date fns; dropped `formatCurrency`, `debounce`, `truncate`, `getInitials`)
  - one-line Prisma pass-throughs in auth/passkey services; never-wired `auth.deleteUser`, `storage.copyFile`, 6 storage DTO aliases
  - vestigial breadcrumb subsystem (zero `addBreadcrumb` callers), dead `createLogger`/`logPerformance`/`parseLimit`/`useBulkUpload`/`todoJobOptions`
  - 4 orphan ui primitives: `alert`, `pagination`, `select`, `tooltip` (423 lines, zero real importers)

  Duplication:

  - The jobs client `Job`/`ScheduledJob` types now alias the server adapter's `QueueJob`/`ScheduledJobInfo` instead of maintaining a second drifting 19-field shape
  - `withJobToast` helper replaces 15 identical try/toast/catch blocks in `useJobs`/`useJobDetail`
  - `TextInputDialog` consolidates the CreateFolder/Rename dialogs

  Also fixes pre-existing breaks on main: the job-logger level gate was typed `pino.LevelWithSilent` (root tsc exited 2), the pretest hook resolved the DEV database when NODE_ENV wasn't set (now `NODE_ENV=test` everywhere; `ensure-test-db.ts` refuses to run when `TEST_DATABASE_URL` is unset), and login + todos e2e specs drifted from the UI copy.

### Patch Changes

- [`18e3200`](https://github.com/AshikNesin/groot/commit/18e3200e3a34db550672c49aa2c5683a4f261b11) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Guard optional S3 env vars in the storage adapter and typecheck fixes

  `packages/core/src/storage/files.ts` now throws a clear error when `STORAGE_DRIVER=s3` but `AWS_DEFAULT_S3_BUCKET` is unset (the vars are optional in env.d.ts, so this previously failed later with a confusing adapter error), and defaults `AWS_REGION` to `us-east-1` when unset. Also: `dialog.tsx` outside-click handlers typecheck cleanly, and `railpack.json` + `config.example.yml` are now part of the boilerplate sync patterns (the live `config.yml` stays project-owned).

## 0.8.1

### Patch Changes

- [`cc632b9`](https://github.com/AshikNesin/groot/commit/cc632b982912b5d9261bfd268813ed25a30ef395) Thanks [@AshikNesin](https://github.com/AshikNesin)! - feat(core): add `copyFile` storage helper

  Mirrors the existing `renameFile` util but uses `files.copy()` so the source
  is preserved. Throws `Boom.notFound` when the source key does not exist,
  matching `renameFile` semantics.

## 0.8.0

### Minor Changes

- [`c097350`](https://github.com/AshikNesin/groot/commit/c0973502ae2e731094876e05dcfc9b3db6b3ccfc) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Database engine is now inferred from the `DATABASE_URL` scheme (`postgresql://` → Postgres, `file:` / bare path → SQLite) instead of a separate `DATABASE_ENGINE` env var. The old knob is removed from `.env.schema`; existing consumers that relied on `DATABASE_ENGINE` should delete it (the scheme now drives `dbEngine`, `isPostgres`, and `isSqlite` everywhere).

- [`c097350`](https://github.com/AshikNesin/groot/commit/c0973502ae2e731094876e05dcfc9b3db6b3ccfc) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Storage adapter is now selected by `STORAGE_DRIVER` (`local` | `s3`, default `local`) instead of branching on `NODE_ENV`. The local filesystem adapter is now valid in every environment, including production single-node deployments; S3 is only loaded when explicitly selected. AWS credentials are no longer marked `@required` in `.env.schema` — they apply only when `STORAGE_DRIVER=s3`.

## 0.7.1

### Patch Changes

- [`b0a391b`](https://github.com/AshikNesin/groot/commit/b0a391b85274ab8cf2f6837b8dda4dadf6f716a1) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Rename `*.validation.ts` to `*.schema.ts`

  These files contain only Zod schemas, not validation logic, so the
  naming was misleading. Renamed `auth`, `passkey`, `app-settings`,
  `storage`, and `todo` validation files to `*.schema.ts` and updated
  all imports across `@groot/core`, `@groot/web`, the docs, and
  `AGENTS.md`. This is a pure rename — no behavior change.

## 0.7.0

### Minor Changes

- [#77](https://github.com/AshikNesin/groot/pull/77) [`e0d78f5`](https://github.com/AshikNesin/groot/commit/e0d78f5d17c27df512cd53ec20277ffdc9cf19bb) Thanks [@exe-dev-github-integration](https://github.com/apps/exe-dev-github-integration)! - feat: dual database engines (SQLite default, PostgreSQL opt-in) + job-queue adapter

  The boilerplate now runs on **SQLite by default** and **PostgreSQL as an opt-in**
  via `DATABASE_ENGINE`, with the background job queue running on a matching
  engine-specific adapter. Application code is engine-agnostic.

  ## @groot/core

  - **Engine selection.** `DATABASE_ENGINE=sqlite` (default) uses
    [better-sqlite3](https://github.com/WiseLibs/better-sqlite3);
    `DATABASE_ENGINE=postgres` uses PostgreSQL via `@prisma/adapter-pg`. The
    driver adapter, the KV backend, and the job queue are all selected by this
    single switch.
  - **Two Prisma schemas kept in parity.** `apps/web/prisma/schema.sqlite.prisma`
    and `apps/web/prisma/schema.postgres.prisma` (Prisma requires a literal
    `provider`). A unit test (`tests/server/prisma/schema-parity.test.ts`)
    guards that the two stay in sync.
  - **`Json` columns on both engines.** Array/JSON fields use Prisma's `Json`
    type — native `JSONB` on Postgres, `TEXT` on SQLite — so the generated client
    types are identical (`runtime.JsonValue`) and there is zero app-code
    branching.
  - **KV backend follows the engine.** Keyv now uses `@keyv/sqlite` on SQLite
    and `@keyv/postgres` on Postgres (was Postgres-only).
  - **Generated client is engine-specific.** The generated Prisma client embeds
    the datasource provider, so switching engines requires regenerating it.
    `pnpm dev` / `pnpm test` (via the `pretest` hook) now regenerate for the
    active engine.

  ## @groot/jobs

  - **Job-queue adapter pattern.** A new `JobQueueAdapter` interface
    (`packages/jobs/src/server/adapter.ts`) captures the operations the rest of
    `@groot/jobs` needs. `client.ts` picks the implementation by engine:
    - **Postgres** → `PgBossAdapter` wraps [pg-boss](https://github.com/timgit/pg-boss).
    - **SQLite** → `HonkerAdapter` wraps
      [`@russellthehippo/honker-node`](https://github.com/russellromney/honker), a
      durable SQLite-backed queue with retries, visibility timeouts, dead-letter
      rows, and cron scheduling.
  - **Normalized job shape.** Both adapters return jobs in a shared `QueueJob`
    shape; feature handlers take a `JobContext<T>`. No `pg-boss` import remains in
    app code, and the dashboard is engine-agnostic.
  - New dependency: `@russellthehippo/honker-node` (SQLite engine only).

  ## groot (app)

  - **SQLite is the default engine.** `DATABASE_ENGINE` defaults to `sqlite`;
    set `DATABASE_ENGINE=postgres` to opt into PostgreSQL.
  - **Dual-engine CI.** `.github/workflows/test.yml` runs the full suite
    (typecheck, lint, test, build) on both engines via a matrix — Postgres leg
    uses a `pgvector/pgvector:pg18` service container. Convenience scripts:
    `pnpm test:sqlite`, `pnpm test:postgres`, `pnpm test:all`.
  - **Build.** Native modules (`better-sqlite3`, `sqlite3`, `pg`,
    `@russellthehippo/honker-node` + platform packages) are externalized in
    `scripts/build.mjs`.
  - **Docs.** New `docs/database-engines.md`; setup, quick-start, architecture,
    jobs, KV, testing, and migration guides updated for both engines.

  See `docs/database-engines.md` for the full engine matrix, the `Json` parity
  strategy, honker specifics, and migration/build gotchas.

## 0.6.1

### Patch Changes

- [#73](https://github.com/AshikNesin/groot/pull/73) [`40eb1ec`](https://github.com/AshikNesin/groot/commit/40eb1ece15b0b3c299b32f12763f2c7be4ff25d0) Thanks [@exe-dev-github-integration](https://github.com/apps/exe-dev-github-integration)! - perf: reduce memory consumption across the stack

  - **Connection pools**: Prisma now uses an explicit `pg.Pool` (`max=5` dev / `max=10` prod, `idleTimeoutMillis=30s`) instead of letting PrismaPg silently create an uncapped pool. KeyvPostgres pool capped at `max=2`. Combined with the PgBoss fix this cuts idle PostgreSQL connections from ~30 to ~6.
  - **Logger**: removed the custom `serializeObject()` + `dayjs()` call from pino's `log` formatter. Every log line was running a 5-level deep recursive object traversal — pino already serialises objects natively, making this pure overhead.
  - **Prisma query events**: `{ level: "query", emit: "event" }` is now only registered in development where the DB-query logger subscribes to it. In production the event listener overhead was paid on every query for nothing.
  - **Body parser limits**: reduced `express.json` / `express.urlencoded` from `50mb` → `1mb`. The 50 MB limit caused `raw-body` to pre-allocate a 50 MB buffer for every incoming request regardless of payload size.
  - **Compression**: added `threshold: 1024` so responses under 1 KB are sent uncompressed, avoiding wasteful CPU on tiny JSON payloads.
  - **S3 adapter lazy-load**: `files-sdk/s3` (which eagerly imports all three `@aws-sdk/*` packages) is now dynamically imported only in production. In development the local-fs adapter is used and `@aws-sdk` never loads.
  - **lodash.mergewith removed**: replaced with a 25-line native `mergeWith()` in `object.utils.ts`. The package was loaded at every boot solely for a one-time config merge.
  - **`@sentry/profiling-node` removed**: was listed as a dependency but never imported anywhere in the codebase — pure dead weight.

## 0.6.0

### Minor Changes

- [#71](https://github.com/AshikNesin/groot/pull/71) [`86c1657`](https://github.com/AshikNesin/groot/commit/86c165721799f81f001ea8f3c986ffc984551b4e) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Flatten API feature modules: merge controller handlers into routes, fold model layer into services, remove index.ts barrels. Each feature is now 3-4 files: routes, service, validation, (optional) jobs.

## 0.5.0

### Minor Changes

- [#69](https://github.com/AshikNesin/groot/pull/69) [`0c47508`](https://github.com/AshikNesin/groot/commit/0c47508c31623b46f051257048c19f7c86c89e2b) Thanks [@AshikNesin](https://github.com/AshikNesin)! - refactor(core): migrate backend validation from middleware to strictly-typed controller helpers

  Replaced the `validateBody`, `validateQuery`, and `validateParams` Express middlewares with inline controller helpers `parseBody`, `parseQuery`, and `parseParams`. This change improves type safety by directly leveraging `z.output<typeof Schema>` inside the controllers, eliminating the need for unsafe `as T` casting.

  - The `req.validated` property has been removed from the Express Request type.
  - All core and shared feature modules (auth, passkey, storage, jobs, settings) have been migrated.

## 0.4.1

### Patch Changes

- [`5f9eddd`](https://github.com/AshikNesin/groot/commit/5f9eddd7bba05222c378578a7d0900dac53d52a2) Thanks [@AshikNesin](https://github.com/AshikNesin)! - refactor: unify cross-package imports on @groot/\* aliases

  Standardizes import style so cross-directory imports always use the
  package alias (`@groot/core/*`, `@groot/shell/*`, `@groot/jobs/*`) while
  same-directory imports stay relative (`./`). Previously these were mixed —
  even within a single file (e.g. `../kv` next to `@groot/core/logger`) —
  making import style inconsistent across the codebase.

  ## @groot/core

  - Converted all cross-directory `../` imports to `@groot/core/*` aliases
    across `ai`, `auth`, `config`, `kv`, `middlewares`, `notification`,
    `passkey`, `settings`, `storage`, and `utils`.
  - Same-directory `./` imports left unchanged.
  - Prisma `../../generated/prisma/client` imports in `database/` kept
    relative (no alias maps to the generated output outside `src/`).

  ## @groot/shell

  - Converted cross-directory `../` imports to `@groot/shell/*` aliases
    across `components`, `hooks`, `lib`, `pages/storage`, `services`, and
    `store`.

  ## @groot/jobs

  - Converted cross-directory `../` imports to `@groot/jobs/client/*`
    aliases across the client `components/`.

## 0.4.0

### Minor Changes

- [`83b3a6f`](https://github.com/AshikNesin/groot/commit/83b3a6f1ce34a28299b00f18645faabf3e9569a8) Thanks [@AshikNesin](https://github.com/AshikNesin)! - refactor: unify API client, form handling, and server response flow

  A cross-cutting refactor of how the frontend talks to the API and how
  controllers shape responses, plus a shared Form primitive.

  ## @groot/core

  - Removed the `*System` namespace barrels (`AISystem`, `AuthSystem`,
    `ErrorSystem`, `KVSystem`, plus the passkey/settings/storage equivalents).
    Callers now use direct named imports instead of convenience namespaces.
  - Added `utils/controller.utils.ts` with `requireUser(req)` and
    `validatedBody<T>(req)` helpers, replacing repeated inline `req.user` /
    `req.body as` boilerplate across controllers.
  - Added `utils/api-response.utils.ts` to standardize controller response
    shapes.
  - Extracted shared Zod field shapes (`emailField`, `passwordField`) in
    `auth.validation.ts` so the client can reuse them for form validation
    (single source of truth).
  - Streamlined `error-handler`, `error-response`, `route-handler`, and
    `validation` middlewares.

  ## @groot/ui

  - Added a `Form` component (`form.tsx`) with `react-hook-form` integration and
    field helpers.

  ## @groot/shell

  - Reworked `lib/api.ts` (the `apiClient`) for simpler, more consistent request
    handling.
  - Added `useToastMutation` hook to standardize mutation + toast feedback.
  - Refactored `Login`, storage dialogs (`CreateFolderDialog`, `RenameDialog`),
    `PasskeyManager`, `AppSettings`, and the `useStorage` / `useAppSettings`
    hooks to build on the new Form component and apiClient.

  ## @groot/jobs

  - Refactored the client API layer (`api.ts`), `useJobs`, `useJobDetail`, and
    `JobsTable` to align with the new apiClient patterns.

## 0.3.0

### Minor Changes

- [#64](https://github.com/AshikNesin/groot/pull/64) [`ae54b49`](https://github.com/AshikNesin/groot/commit/ae54b4920f39b2dbd9432298855210cb4752cd57) Thanks [@AshikNesin](https://github.com/AshikNesin)! - refactor: reorganize codebase architecture

  - Flattened the `packages/` directory, merging `server`, `logger`, and `database` into `core`.
  - Renamed `client` to `shell`.
  - Moved boilerplate `auth`, `settings`, and `storage` modules out of `apps/web/src/client/pages` and into `@groot/shell`.
  - Replaced all legacy paths with their new equivalents in all codebase documentation, tests, and comments.

## 0.2.0

### Minor Changes

- [`07de4af`](https://github.com/AshikNesin/groot/commit/07de4afce92948ac8a657284548d21fb7a670910) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Extract logger into a dedicated `@groot/core/logger` package

  The Pino logger module moves out of `@groot/core/core/logger/` into its own
  flat `@groot/core/logger` package (mirrors `@groot/core/database` as a leaf). This removes
  the `@groot/jobs` → `@groot/core` reach-through for logger exports and gives
  foundational infrastructure its own package boundary.

  **Breaking — migration required for downstream repos:**

  - All `@groot/core/core/logger` imports must move to `@groot/core/logger`. Affected
    surfaces: server middlewares, kv store, shared services, the jobs backend,
    the app bootstrap, and tests that `vi.mock` the logger.
  - The logger no longer reads `env`/`config` eagerly. The server bootstrap must
    call `configureLogger({ level, service, nodeEnv })` once before request
    handling — `apps/web/src/server/index.ts` now does this as the first statement
    in `main()`:
    ```ts
    import { configureLogger } from "@groot/core/logger";
    configureLogger({
      level: config.logging.level,
      service: config.app.name,
      nodeEnv: env.NODE_ENV,
    });
    ```
    This preserves the `config.logging.level` / `config.app.name` YAML knobs.
  - `loggerConfig` / `logLevel` are now live bindings updated by `configureLogger`
    (read them at runtime, not import time). `isDevelopment` reads `process.env.NODE_ENV`
    directly (equivalent to the previous `env.NODE_ENV`).

  Notes:

  - `@groot/core/logger` is a leaf (deps: `pino`, `pino-pretty`, `dayjs`; `@types/express`/`@types/node` dev). No `@groot/*` deps.
  - `@groot/core`, `@groot/jobs`, and `apps/web` now declare `@groot/core/logger` as a workspace dependency.
  - `@groot/core` no longer contains the logger module; the `packages/core/src/logger/` directory is removed.
  - Configured via the esbuild/vitest/tsconfig `@groot/core/logger` alias.

### Patch Changes

- Updated dependencies [[`07de4af`](https://github.com/AshikNesin/groot/commit/07de4afce92948ac8a657284548d21fb7a670910)]:
  - @groot/core/logger@0.1.0

## 0.1.0

### Minor Changes

- [#60](https://github.com/AshikNesin/groot/pull/60) [`0473401`](https://github.com/AshikNesin/groot/commit/0473401aacc5ccd4e67e8def92e98b30ecd72a9a) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Extract all jobs code into a dedicated `@groot/jobs` package

  The entire jobs vertical — pg-boss backend infrastructure, HTTP admin API,
  job logger, the dashboard UI, client types, and API methods — now lives in a
  single `@groot/jobs` package with two flat entry points:

  - `@groot/jobs/server/*` — pg-boss queue/worker/queries, routes, job logger
  - `@groot/jobs/client/*` — dashboard UI, `jobsApi`, types

  Business-specific handlers (`todo.jobs.ts`) and bootstrap wiring stay in
  `apps/web/`. This consolidates jobs code that was previously spread across
  `@groot/core` (`core/job`, `shared/jobs`, `core/logger`), `@groot/shell`
  (`types/jobs`, apiClient methods), and `apps/web` (dashboard UI).

  **Breaking — migration required for downstream repos:**

  - `createJobLogger` / `JobLogStream` / `createJobLogStream` moved from
    `@groot/core/core/logger` → `@groot/jobs/server/logger`. The
    `@groot/core/core/logger` re-exports are removed.
  - The 17 job methods were removed from `apiClient` (`@groot/shell/lib/api`).
    Use `jobsApi` from `@groot/jobs/client` instead.
  - `JobName` changed from an enum (with hardcoded `TODO_*` values) to
    `type JobName = string`. App-specific job names live with their handlers.
  - Server-side imports of job infra must move from
    `@groot/core/core/job/*` and `@groot/core/shared/jobs/*` to
    `@groot/jobs/server/*` (use explicit subpaths like `/worker`, `/logger`,
    `/routes` for the server bundle).
  - The jobs dashboard UI moved from `apps/web/src/client/pages/jobs/` to
    `@groot/jobs/client`. Import pages via `@groot/jobs/client`.

  The `database → logger → job-stream → database` module cycle is resolved as
  a side effect (job-stream left `@groot/core/core/logger`). `pg-boss` is no
  longer a dependency of `@groot/core` (it now lives in `@groot/jobs`).
