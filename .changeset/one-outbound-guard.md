---
"tiny-agents": patch
---

Model provider calls, the `http_request` tool and Web Push endpoint checks share one outbound guard, `packages/agent/src/node/outbound.ts` (`resolvePublic` and `outboundFetch`). It checks the address a name resolves to, connects only to that address, and checks every redirect hop again. Two rules changed:

- A redirect changes the method as the Fetch standard says: a 301 or 302 turns only a POST into a GET, and a 303 turns anything but GET and HEAD into a GET. A model provider's PUT on a 302 stays a PUT.
- Credentials are dropped once a redirect leaves the first URL's origin and are not sent again, even if a later hop comes back. `http_request` used to send a vault credential again when a redirect returned to the first host.

`http_request` with a vault credential now refuses any redirect from https to plain http. Before, it refused one only on the same host.
