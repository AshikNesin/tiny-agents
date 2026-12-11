---
"tiny-agents": minor
"@tiny-agents/agent": minor
---

Skills keep every revision. Each change to a skill's description or instructions bumps `skills.revision` and adds a row to the append-only `skill_revisions` table (migration `0047_skill_revisions` starts existing skills at revision 1). `load_skill` shows the revision, and `save_skill` refuses to update a skill unless it passes the revision it loaded. The owner's text edits carry the revision too (409 when stale), and the Android app sends it when saving a skill. The skill page lists the history with Restore, which writes a new revision with the old text.
