# @tiny-agents/t3code

## 0.3.2

### Patch Changes

- [#1002](https://github.com/AshikNesin/tiny-agents/pull/1002) [`6ea5dee`](https://github.com/AshikNesin/tiny-agents/commit/6ea5dee567cf7893ca24c97c753744f82d4ab451) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A schema that reads stored or received data must now equal the type it is for, or the code does not compile: `schemaFor<T>()` in `@tiny-agents/std` replaces the `z.ZodType<T>` annotation. This found one dropped field: the record of a planned vault use now keeps whether the request only reads. `parseJson`, `parseEach` and the other readers take the schema's type instead of the value's, so an owner plugin that calls `parseJson<Foo>(...)` drops the type argument.

- [#989](https://github.com/AshikNesin/tiny-agents/pull/989) [`b231350`](https://github.com/AshikNesin/tiny-agents/commit/b23135091d079acf7eae69562bbb1593d914e31e) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Tidying with nothing new on screen. One module now writes and reads the
  envelope around a bot-to-bot message (`peer-envelope.ts`), so a change to its
  wording cannot leave the reader behind. If you wrote your own plugin and it
  imports `asksOwner` from the T3 Code contract or `RoutineTrigger` from the
  routines contract, import them from `~/shared/machines/handoff` and
  `~/shared/machines/routine-run` instead.

## 0.3.1

### Patch Changes

- [#964](https://github.com/AshikNesin/tiny-agents/pull/964) [`21c3708`](https://github.com/AshikNesin/tiny-agents/commit/21c3708aaee8e9927cfb1133c742e373578cc854) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Settings folds the Observability and T3 Code tabs into Server and Use from other apps (`apps/web/src/client/pages/settings/sections.ts`). Old `/settings/observability` and `/settings/t3code` links redirect to `/settings/server` and `/settings/mcp` while preserving query strings and hashes.

## 0.3.0

### Minor Changes

- [#889](https://github.com/AshikNesin/tiny-agents/pull/889) [`ee6ccb4`](https://github.com/AshikNesin/tiny-agents/commit/ee6ccb42b8c3e2a3b519ca3c3f5a8e77d2b32194) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A coding hand-off can no longer hang. Every request to T3 Code gives up after `MCP_REQUEST_TIMEOUT_MS` (`packages/t3code/src/mcp.ts`), and open hand-offs are read at the same time. A run gets no more than `RUN_DEADLINE_MS` (`apps/web/src/server/api/t3code/handoffs.verify.ts`); after that it asks you, with "No answer from T3 Code in 6h." A turn that ends without a result keeps waiting, because T3 Code lets a later turn submit it. A request that was not sent because T3 Code was down is sent once T3 Code answers again, under the same id. Stop now steers the cancel into T3 Code's running turn, and the hand-off shows Stopping until that turn ends.

- [#889](https://github.com/AshikNesin/tiny-agents/pull/889) [`ee6ccb4`](https://github.com/AshikNesin/tiny-agents/commit/ee6ccb42b8c3e2a3b519ca3c3f5a8e77d2b32194) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A coding result from T3 Code is now checked against GitHub before it reaches you. Each pull request it names is read with `gh pr view` in your sandbox: its state, head commit and CI. A "done" with red CI, or a pull request it says it merged that is not merged, now asks you with a one-line reason. Pending CI or auto-merge is read again until it settles. When GitHub cannot be read, the card and the reply say "CI not checked" and why. The reply and the hand-off card show GitHub's facts first, then T3 Code's summary and the checks it reports, each labelled as its own words. The orchestrator's output schema (`ORCHESTRATOR_OUTPUT_SCHEMA` in `packages/t3code/src/index.ts`) drops each pull request's `state` for a `merged` claim and adds optional `checks`. The rules are `verifyReport` in `apps/web/src/server/api/t3code/handoffs.verify.ts`.

- [#836](https://github.com/AshikNesin/tiny-agents/pull/836) [`d46b200`](https://github.com/AshikNesin/tiny-agents/commit/d46b2002fdfe09ac61aa33ee4a98f1b0c5934a1c) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Coding work is now only handed to T3 Code; the Code page, projects, pull requests, reviews and the GitHub settings are removed. A bot's `code_start` sends one request to your T3 Code orchestrator thread, which chooses the project, the branch, the pull request and the merge, and the result comes back to the chat, task or routine that asked as "Reply from T3 Code". Set the server, the sign-in and the orchestrator thread in Settings, T3 Code. Bots that were tied to a project become ordinary bots. The request text lives in `packages/t3code/src/index.ts`. Existing code projects, their threads, pull request and review records are deleted by the upgrade; the vault keeps any GitHub credentials. The sign-in to T3 Code now renews itself when T3 Code gives a refresh token, and otherwise asks you to sign in again three days before it ends. The prompt's "Today is" line now uses the same default time zone as routines when no time zone is set, instead of the server's.

- [#835](https://github.com/AshikNesin/tiny-agents/pull/835) [`7e7d385`](https://github.com/AshikNesin/tiny-agents/commit/7e7d385fa77bdd254841e5ed73820073c584d6b3) Thanks [@AshikNesin](https://github.com/AshikNesin)! - T3 Code can now send your code work to one T3 Code thread that orchestrates it, such as your Chief of Staff thread, instead of starting a thread per task. Set its id in Settings, Projects, Outside workers, T3 Code, **Send T3 Code work to orchestrator thread**. Each request is queued there, marked `[tiny-agents request <id>]`, and its result comes back as structured output: the summary, the threads and pull requests it used, or a question that shows as Needs you. That thread opens and merges the pull request by your merge rules; tiny-agents opens none for it and links the ones it reports to the task. Stop queues a cancel message instead of interrupting that thread. If the thread refuses a request, the work starts in its own T3 Code thread and the bot tells you. Leave the setting empty to keep a thread per task. The message and schema live in `packages/t3code/src/index.ts`.

### Patch Changes

- [#829](https://github.com/AshikNesin/tiny-agents/pull/829) [`fbb35e4`](https://github.com/AshikNesin/tiny-agents/commit/fbb35e44e7c7749eb12d0f72fa55085cea8370b2) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A T3 Code task starts even when its T3 Code project has no default model. With no model picked for the task, the worker uses the project's default if it has one, else the model the token's T3 Code session runs on, else the first model of the first ready provider in T3 Code's own list (`bestModelOf` in `packages/t3code/src/index.ts`). Only when no provider is ready does the task fail, saying to turn one on or pick a model.

## 0.2.1

### Patch Changes

- Updated dependencies [[`a41a575`](https://github.com/AshikNesin/tiny-agents/commit/a41a57574cd7301eb28510e372138cddb3f8b850), [`5ffac48`](https://github.com/AshikNesin/tiny-agents/commit/5ffac48c8f9243e2911c51e2443c39aeec34a955)]:
  - @tiny-agents/code@0.5.1

## 0.2.0

### Minor Changes

- [#783](https://github.com/AshikNesin/tiny-agents/pull/783) [`8385fb3`](https://github.com/AshikNesin/tiny-agents/commit/8385fb3634d8aa89fa9e35e7e37b6d77329e9c9c) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Outside workers prove their settings work. Each card in Settings, Projects, Outside workers shows Checking…, Connected or the reason a check failed, and has a **Check connection** button. A worker whose check fails takes no new tasks until a later check passes. T3 Code's projects are listed to pick from in each project's settings, and a task for a project with no T3 Code project takes the one that is a checkout of its repository. Amp's errors now show Amp's own message.

- [#782](https://github.com/AshikNesin/tiny-agents/pull/782) [`a618f25`](https://github.com/AshikNesin/tiny-agents/commit/a618f25ff9da5892e62352c65c9fde4c0345098c) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Bots hand coding work to outside coding agents as well as the sandbox ones, and the app checks the work before reporting it (ADR 0084).
  
  - **Outside workers.** Amp runs a bot's task on its own machines, and T3 Code on your T3 Code server. Add the Amp access token, or the T3 Code server URL and token, under Settings, Projects, Outside workers, and name the Amp project or T3 Code project id in each project's settings. A new worker is one package implementing `CodeWorker` (`packages/code/src/contracts/worker.ts`) and one plugin file.
  - **The finish.** When a bot-started turn ends, the app runs the project's check command, sends a failure back to the worker (`MAX_CHECK_BOUNCES` in `code.finish.ts`), then pushes and opens the pull request. The bot's report carries the check result and the PR link. Turn the PR off per project with **Open a PR when a bot's task finishes**.
  - **Bot tools.** The `code` toolkit is now `code_start`, `code_send`, `code_read`, `code_list` and `code_stop`. `code_status`, `code_models`, `code_resolve` and the `project` toolkit are removed; a project chat uses `code`. `code_start` takes a brief (`goal`, `done_when`, `constraints`, `pointers`), and the task id may be left out of the others.
  - **Projects.** `code_start` accepts `owner/name` or a GitHub URL and adds a repository that is not a project yet. With several projects it uses the one the chat last used.
  - **Finishes.** Each conversation that asked about a task hears its finish.

- [#789](https://github.com/AshikNesin/tiny-agents/pull/789) [`f8b4f94`](https://github.com/AshikNesin/tiny-agents/commit/f8b4f94e5cdcadf14bef888b316af19982af5490) Thanks [@AshikNesin](https://github.com/AshikNesin)! - T3 Code threads show a model picker. The composer hid it for every outside worker, though T3 Code listed its models. A new T3 Code thread now starts on the model you pick, and changing the model in a thread switches it in T3 Code too. An outside worker gets the picker when it can list models and switch one (`configure` on `CodeWorker`).

- [#787](https://github.com/AshikNesin/tiny-agents/pull/787) [`9f6094d`](https://github.com/AshikNesin/tiny-agents/commit/9f6094d187a642a400869786f904b6f8f901ac57) Thanks [@AshikNesin](https://github.com/AshikNesin)! - T3 Code has a **Sign in** button in Settings, Projects, Outside workers. It opens T3 Code's own approval page, and once you approve (with a pairing code from `t3 auth pairing create` if that browser is not signed in to T3 Code), the app saves the token and checks the connection. You no longer copy a token by hand. The 401 message and the token hint now point to Sign in.

### Patch Changes

- Updated dependencies [[`8385fb3`](https://github.com/AshikNesin/tiny-agents/commit/8385fb3634d8aa89fa9e35e7e37b6d77329e9c9c), [`a618f25`](https://github.com/AshikNesin/tiny-agents/commit/a618f25ff9da5892e62352c65c9fde4c0345098c), [`f8b4f94`](https://github.com/AshikNesin/tiny-agents/commit/f8b4f94e5cdcadf14bef888b316af19982af5490)]:
  - @tiny-agents/code@0.5.0
