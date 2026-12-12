---
"tiny-agents": minor
"@tiny-agents/agent": minor
"@tiny-agents/code": minor
"@tiny-agents/github": minor
"@tiny-agents/amp": minor
"@tiny-agents/t3code": minor
---

Bots hand coding work to outside coding agents as well as the sandbox ones, and the app checks the work before reporting it (ADR 0084).

- **Outside workers.** Amp runs a bot's task on its own machines, and T3 Code on your T3 Code server. Add the Amp access token, or the T3 Code server URL and token, under Settings, Projects, Outside workers, and name the Amp project or T3 Code project id in each project's settings. A new worker is one package implementing `CodeWorker` (`packages/code/src/contracts/worker.ts`) and one plugin file.
- **The finish.** When a bot-started turn ends, the app runs the project's check command, sends a failure back to the worker (`MAX_CHECK_BOUNCES` in `code.finish.ts`), then pushes and opens the pull request. The bot's report carries the check result and the PR link. Turn the PR off per project with **Open a PR when a bot's task finishes**.
- **Bot tools.** The `code` toolkit is now `code_start`, `code_send`, `code_read`, `code_list` and `code_stop`. `code_status`, `code_models`, `code_resolve` and the `project` toolkit are removed; a project chat uses `code`. `code_start` takes a brief (`goal`, `done_when`, `constraints`, `pointers`), and the task id may be left out of the others.
- **Projects.** `code_start` accepts `owner/name` or a GitHub URL and adds a repository that is not a project yet. With several projects it uses the one the chat last used.
- **Finishes.** Each conversation that asked about a task hears its finish.
