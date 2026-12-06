# ADR 0056: An endpoint is declared once, as a descriptor in `shared/api`

- Status: **accepted**
- Date: 2026-11-29

## Context

ADR 0051 put each wire type in one place, but an endpoint was still written
four or five times: the server's path string and zod schema, the shared wire
type, a client `*-api.ts` call that repeated the URL by hand and named its
response with `apiClient.<verb><T>`, a queries hook, and the Android client.
174 of 207 `apiClient` calls named `<T>` by hand, and nothing checked it
against what the handler returned. 30 of the 43 commits that changed
`shared/api` also had to change a client api or queries file.

Hono's `hc` client was tried and set aside: `routes()` registers routes
without returning a typed app, `FEATURES` types each router as
`Hono<AppEnv>`, and the client's tsconfig does not include the server.

## Decision

- **A descriptor names an endpoint once.** `endpoint()` in
  `apps/web/src/shared/api/endpoint.ts` takes the response, body and query
  types, then the method and path, and carries all five. A feature keeps its descriptors beside its wire types in
  `shared/api/<area>.ts`. Path params are typed from the path string, so a
  renamed or missing param fails to compile on both sides. `page(path)` names
  a route that answers with a page rather than JSON.
- **The server registers it with `routes().on(endpoint, …)`.** A write method
  takes its access tier first, as `post`, `put`, `patch` and `delete` do
  (`RouteAccess` in `routes.ts`). Middleware goes in an array before the handler. The
  handler's context has the path's params, and it answers with
  `reply(c, data, status?)` from `apps/web/src/server/api/routes.ts`, whose
  type is `EndpointReply<Jsonified<T>>`. `on()` requires the declared
  `EndpointReply<Res>`, so a wrong response fails with both reply types named,
  and a plain `ok()` fails for lacking the reply brand.
- **The client calls it through `client(endpoints)`.** The typed client in
  `apps/web/src/client/lib/endpoint-client.ts` builds one call per descriptor,
  taking `{ params, body, query, headers }` and returning the declared
  response; it fills and encodes the path, and a write method sends its query
  too. A `FormData` body goes as multipart. `pageUrl(route, params)` fills a
  `page()` endpoint's path. A `*-api.ts` file of a converted feature is
  `client(<area>Endpoints)`, and wraps a call only for the step-up a route's
  tier asks for (`steppedCall` from `vault-api.ts`), so the query hooks never
  handle step-up themselves.
- **Features convert one at a time, as a ratchet.** `scripts/lint/endpoints.json`
  lists the converted features and every hand-written registration and
  `apiClient` call left. Lint R26 refuses a hand-written one inside a
  converted feature, and `pnpm check:endpoints` refuses a new one anywhere and
  a list that grows against the base branch. Artifacts and routines are
  converted first; routines is the reference feature.

## Consequences

- `tests/server/checks/endpoint-types.test.ts` compiles fixtures and pins the
  errors: a renamed path param, a missing one, a wrong body, a wrong response
  and a write route with no tier.
- The descriptor does not replace the zod schema: a body is still parsed with
  its schema, and `tests/server/api/wire-types.test.ts` still checks the body
  type against it.
- The Android client still repeats each path. Generating it from the
  descriptors is left for later. `ApiPathsTest.kt` checks every call's method
  and path against the routes the server serves, which
  `tests/server/mobile/wire-fixtures.test.ts` writes to `wire/endpoints.json`.
- A route registered with a computed path is not counted by the ratchet.
- Every feature is converted. An SSE stream answers with an event stream, not
  a reply, so it stays a hand-written registration, named with its reason
  under `exceptions` in `scripts/lint/endpoints.json`; R26 and
  `pnpm check:endpoints` allow those and nothing else.
- ADR 0068 declares the SSE streams with `stream()` and registers them with
  `routes().on()`; only `/api/v1/streams` stays an exception.

## Alternatives considered

- Hono `hc`, for the reasons above.
- Returning data from the handler and letting `on()` call `ok()`. It reads
  well but loses the status code a handler picks per answer (a webhook
  answers 200 for a duplicate and 202 otherwise).
