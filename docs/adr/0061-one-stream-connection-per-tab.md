# 0061: One connection per tab for every event stream

- Status: **accepted**
- Date: 2026-12-06

## Context

The browser follows live updates over SSE streams: the app-wide feed
(`/api/v1/events`), the Code list (`/api/v1/code/events`), an open chat
(`/api/v1/bots/:id/stream`), and a Code thread's events and file changes. A
Code thread page follows four of them at once.

Over HTTP/1.1 a browser opens at most six connections per host, across all
its tabs, and an open stream holds one for as long as the page is shown. Two
Code thread pages side by side took all six, and the second page's ordinary
requests waited forever. Streams already close while a tab is hidden, which
only helps when the windows are not both on screen.

HTTP/2 runs every request over one connection, and every documented deploy
(Caddy, Render, Fly) and the portless dev URL serve it. Plain HTTP remains:
the app's own port behind a user's proxy, a LAN address, `127.0.0.1:3000`, and
the verify runs.

## Decision

- A tab follows all its streams over one connection:
  `GET /api/v1/streams?path=<stream>&path=<stream>…`
  (`apps/web/src/server/api/bots/bots.streams.ts`).
- The server runs each named stream in-process through the app's own `fetch`,
  so it passes the same session, guest and access checks as a direct request,
  and sends each event as `{"stream": <place in the list>, "event": …}`.
- Only paths under `/api/v1/`, never `/api/v1/streams` itself, and at most 12
  per connection.
- Guests may open it (`GUEST_ACCESS` in `apps/web/src/shared/guest-access.ts`):
  each stream on it passes the guest guard again, so a guest reaches no
  stream they could not open directly.
- `subscribeSse` (`apps/web/src/client/lib/sse.ts`) keeps its signature. Every
  subscriber takes its own place in the list, so a second subscriber to the
  same path still gets that stream's first snapshot. When subscribers come or
  go, the tab reopens the connection with the new list, once per tick.
- Any stream ending ends the whole response, and the client reconnects all of
  them with its backoff: streams end on purpose (a new chat ends its bot's
  stream) and expect that reconnect. A stream refused at the start (401, 403,
  404, or not a stream) sends one error event in its place and stays closed;
  a 429 or 5xx ends the response so the client retries.
- A reader that stops reading is dropped once 2 MB wait for it, as `openSse`
  drops one, and reconnects.

## Consequences

- Any number of thread pages fit, each holding one connection.
- Opening or leaving a stream reopens the tab's others, which then send their
  snapshot again. Every stream already starts with a snapshot on reconnect, so
  the cost is a re-send, not a new behaviour.
- One stream refused with 5xx makes the tab's other streams reconnect too.
- The route is a hand-written SSE registration, an exception to ADR 0056.
- ADR 0068 changed `subscribeSse` to take a `stream()` descriptor and an
  `onRefused` callback, and a refused stream is sent as `{"stream": n,
  "refused": status}` instead of an error event. The single connection per
  tab is unchanged.

## Alternatives considered

- **HTTP/2 everywhere.** Browsers speak HTTP/2 only over TLS, so plain HTTP
  would need a certificate the user does not have.
- **Merging fewer streams** (a thread's changes into its events). Three per
  page still fills six with two pages, and it changes each feature's server.
- **Sharing streams across tabs** (a SharedWorker or a leader tab with
  BroadcastChannel). Tabs follow different streams, so it still needs a
  multiplexed connection, plus leader election.
- **A WebSocket per tab.** Same multiplexing, plus a second transport to keep
  alive through proxies next to SSE.
