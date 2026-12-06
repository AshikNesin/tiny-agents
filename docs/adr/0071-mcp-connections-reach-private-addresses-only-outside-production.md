# 0071: MCP connections reach private addresses only outside production

- Status: **proposed**
- Date: 2026-12-06

## Context

An MCP connection is a URL the owner types. The server, not the browser,
connects to it. A URL whose name resolves to a private address
(127.0.0.1, 10.x, 169.254.169.254 and so on) makes the server reach a
service on its own network, such as a cloud metadata endpoint. A redirect
can do the same with a URL that looked public when it was saved.

During development the common case is the opposite: the MCP server under
test runs on `localhost`, often over plain http.

Until AshikNesin/tiny-agents#705 only the URL's name was checked, only on
save, and only in production. Each request then did its own DNS lookup, so a
public name that later resolved to a private address was reached.

## Decision

- **One required switch.** `mcpPrivateNetwork` in `app-root.ts` is a
  required field, `NODE_ENV !== "production"`. Nothing else turns the check
  off.
- **Every MCP request goes through `mcpFetch`**
  (`connections/mcp-fetch.ts`). It resolves the name once with
  `resolvePublic`, refuses a private address unless the switch is on, and
  connects to the address it checked (`pinnedFetch`).
- **Redirects are checked hop by hop.** A request that follows redirects goes
  through `outboundFetch`, which checks each new address. Once a redirect
  leaves the server's origin, the `authorization` header and the
  connection's own secret header are dropped. A request that asks for
  redirects back (`redirect: "manual"`) gets them unfollowed.
- **https only in production.** With the switch on, http is allowed too.

## Alternatives not chosen

- **A per-connection opt-in, as provider accounts have** (ADR 0031,
  "Outbound requests are checked after DNS"). This would let a production
  install reach an MCP server on its own LAN. It is not built: no
  production use has asked for it yet. This is the open question.
- **Check only on save.** Lost: DNS can change after the check.

## Consequences

- In production, an MCP server on the same machine or LAN cannot be added.
  Run it behind a public https name, or add the opt-in above.
- Each MCP request opens a new pinned connection; there is no connection
  reuse.
- A stream that is already open is not cut off if its name later resolves
  elsewhere.
