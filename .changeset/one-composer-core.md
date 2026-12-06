---
"tiny-agents": patch
---

Chat and Code share one composer core (`useComposer` in `apps/web/src/client/lib/use-composer.ts`). Chat now keeps a message in the box until the server accepts it, as Code does, instead of clearing first and putting it back on a refusal; files staged and tools picked while a message is sending stay after it goes, in both composers. Offline, chat still queues each message as an Echo and clears the box; if the server refuses a queued message once back online, its text returns to the box ahead of anything typed since.
