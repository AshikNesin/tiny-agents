---
"tiny-agents": minor
"@tiny-agents/agent": minor
---

Rebuild memory around virtual Markdown pages (`USER.md` and `shared/*.md` shared across all bots, `MEMORY.md` and `topics/*.md` per bot) backed by SQLite FTS5 search, write-time secret redaction, optimistic revision concurrency, revision history with one-click undo, background capture, and Dream consolidation. Removed `MemoryCategory` and the legacy flat-memory tools and CRUD routes; existing active `memories` rows lazily seed each bot's `MEMORY.md` on first read.
