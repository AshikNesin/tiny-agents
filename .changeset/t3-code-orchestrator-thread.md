---
"tiny-agents": minor
"@tiny-agents/t3code": minor
"@tiny-agents/code": minor
---

T3 Code can now send your code work to one T3 Code thread that orchestrates it, such as your Chief of Staff thread, instead of starting a thread per task. Set its id in Settings, Projects, Outside workers, T3 Code, **Send T3 Code work to orchestrator thread**. Each request is queued there, marked `[tiny-agents request <id>]`, and its result comes back as structured output: the summary, the threads and pull requests it used, or a question that shows as Needs you. That thread opens and merges the pull request by your merge rules; tiny-agents opens none for it and links the ones it reports to the task. Stop queues a cancel message instead of interrupting that thread. If the thread refuses a request, the work starts in its own T3 Code thread and the bot tells you. Leave the setting empty to keep a thread per task. The message and schema live in `packages/t3code/src/orchestrator.ts`.
