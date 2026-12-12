---
"@tiny-agents/agent": minor
"tiny-agents": minor
---

Artifacts belong to the bot and the model edits them with three tools instead of five (ADR 0083; `packages/agent/src/toolkits/artifacts.ts`): `artifact_write` creates or replaces, `artifact_edit` applies exact `old_text`/`new_text` edits, saving the ones that match and showing the closest text for any that fail, and `artifact_read` lists the bot's artifacts or reads a window or the lines matching a search. The server issues short ids (`art_…`), derives how an artifact shows from its filename, and tracks what each chat has seen, so a whole write is refused when the owner changed the artifact after the bot last saw it. Migration 0049 carries stored tool permissions over to the new names.
