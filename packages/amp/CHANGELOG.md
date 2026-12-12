# @tiny-agents/amp

## 0.2.0

### Minor Changes

- [#783](https://github.com/AshikNesin/tiny-agents/pull/783) [`8385fb3`](https://github.com/AshikNesin/tiny-agents/commit/8385fb3634d8aa89fa9e35e7e37b6d77329e9c9c) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Outside workers prove their settings work. Each card in Settings, Projects, Outside workers shows Checking…, Connected or the reason a check failed, and has a **Check connection** button. A worker whose check fails takes no new tasks until a later check passes. T3 Code's projects are listed to pick from in each project's settings, and a task for a project with no T3 Code project takes the one that is a checkout of its repository. Amp's errors now show Amp's own message.

- [#782](https://github.com/AshikNesin/tiny-agents/pull/782) [`a618f25`](https://github.com/AshikNesin/tiny-agents/commit/a618f25ff9da5892e62352c65c9fde4c0345098c) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Bots hand coding work to outside coding agents as well as the sandbox ones, and the app checks the work before reporting it (ADR 0084).
  
  - **Outside workers.** Amp runs a bot's task on its own machines, and T3 Code on your T3 Code server. Add the Amp access token, or the T3 Code server URL and token, under Settings, Projects, Outside workers, and name the Amp project or T3 Code project id in each project's settings. A new worker is one package implementing `CodeWorker` (`packages/code/src/contracts/worker.ts`) and one plugin file.
  - **The finish.** When a bot-started turn ends, the app runs the project's check command, sends a failure back to the worker (`MAX_CHECK_BOUNCES` in `code.finish.ts`), then pushes and opens the pull request. The bot's report carries the check result and the PR link. Turn the PR off per project with **Open a PR when a bot's task finishes**.
  - **Bot tools.** The `code` toolkit is now `code_start`, `code_send`, `code_read`, `code_list` and `code_stop`. `code_status`, `code_models`, `code_resolve` and the `project` toolkit are removed; a project chat uses `code`. `code_start` takes a brief (`goal`, `done_when`, `constraints`, `pointers`), and the task id may be left out of the others.
  - **Projects.** `code_start` accepts `owner/name` or a GitHub URL and adds a repository that is not a project yet. With several projects it uses the one the chat last used.
  - **Finishes.** Each conversation that asked about a task hears its finish.

### Patch Changes

- Updated dependencies [[`8385fb3`](https://github.com/AshikNesin/tiny-agents/commit/8385fb3634d8aa89fa9e35e7e37b6d77329e9c9c), [`a618f25`](https://github.com/AshikNesin/tiny-agents/commit/a618f25ff9da5892e62352c65c9fde4c0345098c), [`f8b4f94`](https://github.com/AshikNesin/tiny-agents/commit/f8b4f94e5cdcadf14bef888b316af19982af5490)]:
  - @tiny-agents/code@0.5.0
