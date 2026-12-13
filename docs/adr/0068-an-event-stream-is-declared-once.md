# 0068: An event stream is declared once, as a `stream()` descriptor

- Status: **accepted** (amends [0056](0056-an-endpoint-is-declared-once.md), [0061](0061-one-stream-connection-per-tab.md))
- Date: 2026-12-06

## Context

ADR 0056 declared every JSON endpoint once, but left the five SSE streams
(the events feed, a bot's chat, the Code list, a Code thread's events and its
changes) hand-written: `subscribeSse(path, onEvent)` took a string and handed
its listener `unknown`. Each caller built its path by hand (`"/api/v1/events"`,
`` `/api/v1/bots/${botId}/stream` ``, `codeStreams` in `lib/code/api.ts`) and
cast the event to the type it hoped for. Nothing tied that type to what the
server wrote, and the changes stream's event type lived only on the server.
Test fakes keyed streams by URL, so tests rebuilt the same paths.

`subscribeSse` also gave every subscriber a `{ type: "error" }` event when the
tab's connection was refused, and `/api/v1/streams` sent one in place of a
stream it could not open. The stream itself never sent it, yet a caller read
it as one of the stream's events (the changes stream's cast had no such
member at all), and could not tell a refused stream from one whose handler
failed.

## Decision

- `stream<Event>()(path)` in `apps/web/src/shared/api/endpoint.ts` names a
  stream beside its wire types (`botStreams` in `shared/api/bots.ts`,
  `codeStreams` in `shared/api/code.ts`). It is an `endpoint` whose response is
  `EventStream<Event>`, so path params are typed as for any endpoint.
- The server registers it with `routes().on(stream, handler)`. The handler
  answers with `openSse()`, which now returns `StreamReply<Event>`
  (`apps/web/src/server/api/routes.ts`), so a write the descriptor does not
  declare fails to compile, and so does a plain `Response`.
- The client calls `subscribeSse(stream, { params, onEvent, onOpen, onDrop,
  onRefused, signal })`. `params` is required when the path has any, and
  `onEvent` gets the declared event type, so no caller casts.
- A refusal is `onRefused(status)`, not an event. `/api/v1/streams` sends
  `{"stream": n, "refused": status}` for a stream it could not open; the tab
  calls that subscriber's `onRefused`, and every subscriber's when the whole
  connection is refused. The `{ type: "error" }` that `openSse` writes when a
  stream's handler throws is still an event, because the server sends it.
- The test fake (`tests/client/fakes/sse.ts`) keys streams by descriptor and
  params: `streamAt(codeStreams.threadEvents, { id }).send(…)` takes typed
  events.

## Consequences

- `scripts/lint/endpoints.json` no longer lists the five streams as
  exceptions; only `/api/v1/streams`, which carries other streams, stays one.
- `tests/server/checks/endpoint-types.test.ts` pins the errors for a stream
  that writes an undeclared event, answers with a plain `Response`, or is
  subscribed without its params or read for a field it does not have.
- This changes `subscribeSse`'s signature, which ADR 0061 said it kept. The
  one-connection-per-tab design is unchanged: each subscriber still takes its
  own place in the list, and the path is the filled descriptor.
- A bot's chat treats a refusal as a drop (`onRefused: onDrop`), as it treated
  the old error event; a Code thread shows `SSE <status>`, as before.

## Alternatives considered

- **Keep the string path and add a generic, `subscribeSse<E>(path, …)`.** The
  type would still be the caller's guess, and the path still hand-built.
- **A separate `routes().stream()` method.** It would repeat what `on()`
  already does for a GET; a response marker on the descriptor reuses `on()`,
  the ratchet and its lint unchanged.
- **Keep the refusal as an error event and only type the rest.** Every union
  would keep a member no stream sends, and a caller could not tell a refused
  stream from a failed one.
