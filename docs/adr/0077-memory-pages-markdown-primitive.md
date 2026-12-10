# ADR 0077: Memory is a 3-tier tree of virtual Markdown pages

- Status: **accepted**
- Date: 2026-12-10

## Context

Memory originally stored up to 60 flat 300-character sentences per bot in the
`memories` table and injected all of them into every prompt. That model had
five structural limits:

1. Every bot learned who the owner is from scratch; there was no shared owner
   profile (`USER.md`).
2. Flat single-sentence bullets could not represent structured project notes,
   workflows, or domain context without bloating the always-loaded prompt.
3. Archived or deep notes could not be searched by the model on demand.
4. Writes had no deterministic secret redaction before reaching storage.
5. Users could edit or delete rows, but had no change journal, diffs, or
   one-click undo when background learning changed memory.

## Decision

- **Virtual Markdown pages in SQLite (`memory_pages`) with an append-only
  revision journal (`memory_revisions`) and an FTS5 index
  (`memory_pages_fts`).** Pages behave like plain Markdown files (`USER.md`,
  `MEMORY.md`, `topics/<slug>.md`) that can be edited directly or exported as
  Markdown, while keeping ACID optimistic concurrency (`revision`), atomic
  writes, and zero container-volume drift across web and mobile clients.
- **Three tiers with hard character budgets:**
  - **Common owner core (`USER.md`, shared across all bots):** hard cap of 1,800 chars
    (~450 tokens).
  - **Common owner topics (`shared/<slug>.md`, shared across all bots):** up to
    12,000 chars each, loaded on demand and indexed for every bot.
  - **Bot core (`MEMORY.md`, per bot):** hard cap of 3,200 chars (~800 tokens).
  - **Topic index (auto-generated 1-line hooks for `shared/*.md` and
    `topics/*.md`):** hard cap of 1,200 chars (~300 tokens). Topic bodies
    (`shared/<slug>.md` and `topics/<slug>.md`, up to 12,000 chars each) stay
    out of the prompt until read via `memory_read` or found via
    `memory_search` (FTS5 BM25, no embeddings).
- **Frozen session snapshot for prompt caching.** The rendered `<memory>`
  section carries usage gauges (`[42% — 1,340/3,200 chars]`) and stays frozen
  for the duration of a conversation when only that conversation's own tool or
  capture writes occurred, preserving the provider's prefix cache. Fresh chats
  or external/user edits refresh the snapshot cleanly.
- **Write-time secret redaction and provenance.** All writes pass through
  `redactMemorySecrets` (`memories.redact.ts`) before persistence. Background
  capture reads only owner-authored turns (excluding peer, guest, routine, and
  error turns) and checks optimistic revisions so user edits mid-call are never
  overwritten.
- **Background capture and Dream consolidation.** Idle-chat capture (2 minutes
  quiet or 6 owner turns) proposes surgical Markdown updates to `USER.md`,
  `MEMORY.md`, or `topics/<slug>.md`. Scheduled Dream consolidation (daily at
  03:30 and on-demand from the UI) deduplicates, resolves contradictions in
  place, drops expired `(until YYYY-MM-DD)` items, moves verbose details into
  topic pages, and keeps core pages within budget. Every mutation records a
  revision row for one-click undo.
- **No categories, minimal migration bridge.** `MemoryCategory`, the legacy
  `remember`/`forget` tools, and `/bots/:id/memories` CRUD routes are removed.
  Only the `memories` table stays in SQLite so active legacy rows lazily seed a
  bot's initial `MEMORY.md` on first read.

## Consequences

- Always-loaded memory stays under ~1,550 tokens with near-100% prompt-cache
  stability during a chat, while deeper knowledge scales to arbitrary topic
  pages at zero baseline token cost.
- Every automatic or manual change is inspectable and reversible via
  `memory_revisions`.
