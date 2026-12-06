---
"tiny-agents": patch
---

Each live event stream is declared once with `stream()` beside its wire types (`botStreams` in `apps/web/src/shared/api/bots.ts`, `codeStreams` in `apps/web/src/shared/api/code.ts`), registered with `routes().on()` and followed with `subscribeSse(stream, { params, onEvent, onRefused })`, so the server's events and the browser's handlers are checked against one type. A stream the server refuses now reaches its subscriber through `onRefused` instead of a made-up error event.
