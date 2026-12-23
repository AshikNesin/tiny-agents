# ADR 0074: Bots search past chats on demand

- Status: **accepted**
- Date: 2026-12-09
- Issue: #746

## Context

A bot's memory was a list of facts a side model extracts after each chat
(`apps/web/src/server/api/memories/`). The whole list goes into the stored
`memory` prompt section. That covers what should shape every reply, such as
preferences. It cannot answer "what port did we pick for staging?": the fact
was never extracted, and the model had no way to read an earlier chat.

Issue #746 proposed a hybrid: tag each fact with a topic and a confidence and
pick facts per turn by a weighted score, copy chat text into the app database
with a cursor, a state table, hashes and a nightly reconciliation, and inject
the best keyword matches into every request.

## Decision

- **The fact list is unchanged and still sent whole.** Its size is bounded by
  `MEMORY_MAX_ACTIVE` and `MEMORY_RENDER_CHAR_CAP`, and it sits in the part of
  the prompt the provider caches. Picking facts per turn by word overlap would
  save little and would leave out a preference whenever the question does not
  repeat its words.
- **The model searches when it needs to.** The `past-chats` toolkit
  (`packages/agent/src/toolkits/past-chats.ts`) gives every bot
  `search_past_chats`. Nothing is injected per turn, so a turn that needs no
  recall pays nothing, and old chat text only reaches the model as a labelled,
  quoted tool result it asked for.
- **Search reads a copy that can always be rebuilt.** pi-durable's transcript
  stays the source of truth. `chat_log` and its FTS5 index `chat_log_fts`
  (migration `0044_chat_log.sql`) hold the owner's and the bot's messages.
  `syncConversation` (`apps/web/src/core-plugins/past-chats/server/past-chats.log.ts`)
  reads a chat through `runtime.readChat`, inserts the messages the copy lacks
  and deletes the ones the chat no longer shows. Transcript entries never
  change, so it needs no cursor and no hashes, and running it twice changes
  nothing.
- **Sync runs after each turn and at boot, one at a time.** The plugin
  (`past-chats.plugin.ts`) listens to `turn.ended`. `createChatLogSync`
  (`past-chats.sync.ts`) queues every sync and reads the chat inside its turn
  in the queue, so an older read can never overwrite a newer one. At boot it
  copies each bot's current chat and any past chat with no rows, which is also
  the backfill. A failed sync is repaired by the next turn or the next boot.
- **What is searchable is decided at query time.** A row counts only while its
  conversation is the bot's current chat or has a `bot_chats` row, so a deleted
  past chat stops matching at once. `pruneChatLog` removes its rows at boot.
- **It follows the bot's memory switch.** With memory off, nothing is copied
  and the tool refuses.

## Alternatives

- **Inject matching chunks on every turn.** Rejected for now: a keyword OR
  query always returns something, so most turns would carry unrelated text
  right before the question. Worth revisiting only if a measured test shows the
  model fails to search when it should.
- **Per-turn fact selection (topic, confidence, recency).** Rejected: see the
  first decision.
- **Search pi-durable's `agent.db` directly.** Rejected in #746's own tests:
  entries are JSON blobs, forks inherit entries from a parent, and FTS5 cannot
  index the projection.
- **A nightly reconciliation with drift monitoring.** Rejected: a copy of an
  append-only source can only miss rows or hold a hidden one, and the repeatable
  sync fixes both.
- **Embeddings.** Rejected: BM25 with stemming needs no model call and no
  vector store.

## Consequences

- A recall costs one extra model round trip, on the turns that need it.
- The toolkit's description is in every request, cached with the other tools.
- Deleting the `chat_log` rows and restarting rebuilds the copy.
- The text of a deleted past chat stays in `chat_log` until the next boot, and
  in pi-durable's store as before.
- Counting across chats ("how many deploys failed?") is still unreliable; that
  needs events recorded by code, not search.
