---
"tiny-agents": patch
---

Undoing an edit of an earlier turn (`undoRewind` in `code.rewind.ts`) now ends the edited turn's run as stopped through `abandonTurn` in `code.turns.ts` (`endStoppingRun` in `code.runs.ts`). Before, the run was only marked stopping and waited for a turn end, but the forked conversation that turn ran in is no longer the thread's after Undo, so its turn end never reached the thread and the run stayed stopping.
