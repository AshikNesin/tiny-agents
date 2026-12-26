# @tiny-agents/agent

## 1.8.1

### Patch Changes

- [#1033](https://github.com/AshikNesin/tiny-agents/pull/1033) [`0315744`](https://github.com/AshikNesin/tiny-agents/commit/03157444db010247bce1eb936cdfe606a919292a) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Add live voice calls (`apps/web/src/core-plugins/calls/`) behind a self-contained plugin switch, `VoiceLine` port with GPT-Live 1.2 WebRTC/sideband adapter, `ShellBars` and `ChatHeaderActions` page slots, transient `model.before` call context, redial, standby, deterministic voice approvals and `ask_owner` answers, busy-work classification, opening briefings, closing missed-work check, and browser audio ducking.

## 1.8.0

### Minor Changes

- [#987](https://github.com/AshikNesin/tiny-agents/pull/987) [`f8c96d2`](https://github.com/AshikNesin/tiny-agents/commit/f8c96d253b41b17ea0dc01312f61bccd7932771e) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Routines, tasks, T3 Code and self-heal define their own notifications and give them to the core through one slot (ADR 0142). The Assistants, T3 Code and My Chrome settings cards are slot gifts too, so they sit above their sections' own rows. The `vault` tool is removed: its fill, request and capture actions never had anything behind them, and `vault_list`, `browser_fill_secret`, `computer_fill_secret`, `request_credentials` and `browser_save_secret` do each job. The hand-over box on Tasks uses the composer's suggestion menu. An owner plugin that imports `~/server/api/notifications/notifications.events` or `notifications.wiring` for a plugin's event must import that plugin's own notifications file.

- [#991](https://github.com/AshikNesin/tiny-agents/pull/991) [`f56d55a`](https://github.com/AshikNesin/tiny-agents/commit/f56d55a230d9b4ffe0107b03a4913b8a8aed7f79) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A bot's autonomy dial now applies in its own chat, not only in its tasks. At **Do the safe part** the bot writes files, drafts and memory without an approval card; at **Do it, tell me** it also sends, posts and runs commands without one. Deleting, new credentials and vault use still ask, and so does anything a guest, another bot or a scheduled run started. Before, every such call in the chat went to auto-review and then to a card.

- [#984](https://github.com/AshikNesin/tiny-agents/pull/984) [`514888d`](https://github.com/AshikNesin/tiny-agents/commit/514888d0462be4d3d2f10d813f7ee8554ded5df6) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A change to a plugin can be undone. The app keeps the last versions of each plugin that ran; "Undo last change" on the plugin's row, in Settings or in the chat, goes back one and runs it at once. Bots get an `undo_plugin` tool (ADR 0141).

### Patch Changes

- [#1002](https://github.com/AshikNesin/tiny-agents/pull/1002) [`6ea5dee`](https://github.com/AshikNesin/tiny-agents/commit/6ea5dee567cf7893ca24c97c753744f82d4ab451) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A schema that reads stored or received data must now equal the type it is for, or the code does not compile: `schemaFor<T>()` in `@tiny-agents/std` replaces the `z.ZodType<T>` annotation. This found one dropped field: the record of a planned vault use now keeps whether the request only reads. `parseJson`, `parseEach` and the other readers take the schema's type instead of the value's, so an owner plugin that calls `parseJson<Foo>(...)` drops the type argument.

- [#987](https://github.com/AshikNesin/tiny-agents/pull/987) [`f8c96d2`](https://github.com/AshikNesin/tiny-agents/commit/f8c96d253b41b17ea0dc01312f61bccd7932771e) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Text from an MCP server or a sandbox command can no longer close the fence that marks it as untrusted: every tool now wraps such text through one `fence` in `packages/agent/src/tool-text.ts`. A finished tool call redraws when a plugin that gives it a card arrives, through the new `useSlot` hook. The stream transport moved from `api/bots` to `api/streams`, so an owner plugin that imports `~/server/api/bots/bots.sse` must import `~/server/api/streams/streams.sse` instead; `~/client/components/ResizablePane` and `~/client/lib/xterm` left the plugin door for the artifacts and terminal plugins' own folders.

- [#988](https://github.com/AshikNesin/tiny-agents/pull/988) [`d8efcd1`](https://github.com/AshikNesin/tiny-agents/commit/d8efcd1852b3ff6f8745ed2fb04d2aa55db7715a) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Tidying with nothing new on screen. A plugin now keeps the code only it uses
  in its own folder (ADR 0143), and the browser and computer session files sit
  with the live-view routes. If you wrote your own plugin and it imports
  `~/shared/task-protocol`, `~/shared/task-report`, `~/shared/brief`,
  `~/shared/handoff-link`, `~/shared/routines-schedule`,
  `~/shared/machines/routine` or a `~/server/api/bots/browser…` or
  `computer.sessions` path, it must import the new path or it will not load.

- [#989](https://github.com/AshikNesin/tiny-agents/pull/989) [`b231350`](https://github.com/AshikNesin/tiny-agents/commit/b23135091d079acf7eae69562bbb1593d914e31e) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Tidying with nothing new on screen. One module now writes and reads the
  envelope around a bot-to-bot message (`peer-envelope.ts`), so a change to its
  wording cannot leave the reader behind. If you wrote your own plugin and it
  imports `asksOwner` from the T3 Code contract or `RoutineTrigger` from the
  routines contract, import them from `~/shared/machines/handoff` and
  `~/shared/machines/routine-run` instead.
- Updated dependencies [[`6ea5dee`](https://github.com/AshikNesin/tiny-agents/commit/6ea5dee567cf7893ca24c97c753744f82d4ab451), [`2265ebe`](https://github.com/AshikNesin/tiny-agents/commit/2265ebed584c971239ba3a6e078c90694b1a4e65), [`b231350`](https://github.com/AshikNesin/tiny-agents/commit/b23135091d079acf7eae69562bbb1593d914e31e)]:
  - @tiny-agents/std@0.1.1
  - @groot/ai@1.3.0
  - @tiny-agents/sandbox@0.6.1

## 1.7.0

### Minor Changes

- [#959](https://github.com/AshikNesin/tiny-agents/pull/959) [`5de393c`](https://github.com/AshikNesin/tiny-agents/commit/5de393c0d20f80f396574af62d4f6ce1c1a68779) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Auto-review now works with any configured chat model when no dedicated classifier model is set (`packages/agent/src/model-roles.ts`, `packages/agent/src/classifier.ts`). Dedicated classifier models keep the fast `models.classify` path; chat-model reviews run a structured JSON check with strict fail-closed validation, and Settings → Models lets you pick either a classifier or a chat model for Auto-review.

- [#980](https://github.com/AshikNesin/tiny-agents/pull/980) [`6e5d775`](https://github.com/AshikNesin/tiny-agents/commit/6e5d775d9a5da9828abf9b044c500cfa574ede01) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A plugin of your own can now be deleted: with Delete in Settings, Plugins, or by a bot with its new `delete_plugin` tool, which asks you every time. The plugin is stopped first, then its folder, approval, saved data and allowed tools are removed. Built-in plugins cannot be deleted (ADR 0138).

- [#968](https://github.com/AshikNesin/tiny-agents/pull/968) [`fb693c2`](https://github.com/AshikNesin/tiny-agents/commit/fb693c22cdfe5879b042bc4f77f52ffc86b57081) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The model layer is now groot's shared `@groot/ai` (`packages/ai`), synced from groot, and the app's own models package is gone (ADR 0137). Saved accounts, models and roles are read as before. Settings, Models can connect a tiny-ai-gateway as its own kind, with or without a key: "Detect automatically" recognises one, and its Claude models are called on the Messages API. `@tiny-agents/agent` no longer re-exports the model names; import them from `@groot/ai`. This app's roles and provider options are in `packages/agent/src/model-roles.ts`.

- [#918](https://github.com/AshikNesin/tiny-agents/pull/918) [`acbea65`](https://github.com/AshikNesin/tiny-agents/commit/acbea65db8c9c1994e39e000b06ff256004e96c6) Thanks [@AshikNesin](https://github.com/AshikNesin)! - `tiny-agents` is a command that drives a bot's browser from a terminal, installed from Settings → Use from other apps (`docs/guides/command-line.md`). A connected assistant now also gets the images a tool returns, such as browser screenshots.

### Patch Changes

- [#958](https://github.com/AshikNesin/tiny-agents/pull/958) [`58859a3`](https://github.com/AshikNesin/tiny-agents/commit/58859a365d49ca3cedf2bdef9f995df0d55f6826) Thanks [@AshikNesin](https://github.com/AshikNesin)! - "Always allow" and "Allow for every bot" on an approval card for a tool called from a `codemode` script now allow that tool. Before, they allowed `codemode` itself, which already ran without asking, so the same tool asked again on the next script. A choice made on such a card before this fix saved nothing useful and is not migrated: choose it once more.

- [#977](https://github.com/AshikNesin/tiny-agents/pull/977) [`8b66c2d`](https://github.com/AshikNesin/tiny-agents/commit/8b66c2d18b11d9bf4a11cc3f53b476f4993694e0) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Auto-review works again on chat models that think before they answer or refuse a temperature, such as Claude Haiku 5.5: `packages/agent/src/classifier.ts` leaves room and time for the thinking, and leaves the temperature out where the model catalog says it is refused. What auto-review approves has not changed, and a failed or cut-off answer still never approves.

- [#963](https://github.com/AshikNesin/tiny-agents/pull/963) [`8a9f8cc`](https://github.com/AshikNesin/tiny-agents/commit/8a9f8ccebba388b7c9e4280677e359eb34309a37) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Settings has a Sandbox section (`apps/web/src/client/components/SandboxSettings.tsx`) under Bots. It holds the Sandbox switch, where the sandbox runs, its SSH key and outbound allowlist, and the Computer switch and desktop options, which moved out of Features. In-app links and setup hints for Sandbox, Terminal and Computer now point to `Settings → Sandbox` (`/settings/sandbox`).

- [#926](https://github.com/AshikNesin/tiny-agents/pull/926) [`a07f8ab`](https://github.com/AshikNesin/tiny-agents/commit/a07f8ab816871c222b59b8159ef6922ce002b2d2) Thanks [@AshikNesin](https://github.com/AshikNesin)! - `browser_save_secret` refuses a header name that cannot be sent before it asks the owner, instead of after they approve.
- Updated dependencies [[`acbea65`](https://github.com/AshikNesin/tiny-agents/commit/acbea65db8c9c1994e39e000b06ff256004e96c6), [`acbea65`](https://github.com/AshikNesin/tiny-agents/commit/acbea65db8c9c1994e39e000b06ff256004e96c6), [`8a9f8cc`](https://github.com/AshikNesin/tiny-agents/commit/8a9f8ccebba388b7c9e4280677e359eb34309a37)]:
  - @tiny-agents/sandbox@0.6.0

## 1.6.1

### Patch Changes

- [#909](https://github.com/AshikNesin/tiny-agents/pull/909) [`80c3382`](https://github.com/AshikNesin/tiny-agents/commit/80c3382932d9764e9fed8b1787382b134939df61) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Recover from strict OpenAI-compatible provider errors when a model tries to call a cataloged tool directly instead of via `call_tool`/`codemode`, and strip unsupported `reasoning_content` / `reasoning` / `reasoning_text` properties from replayed assistant messages (`packages/models/src/openai-compat.ts`, `packages/models/src/discovery.ts`, `packages/agent/src/context-trim.ts`, `packages/agent/src/tools-primitive.ts`, `packages/agent/src/runtime.ts`).

- [#911](https://github.com/AshikNesin/tiny-agents/pull/911) [`678d66b`](https://github.com/AshikNesin/tiny-agents/commit/678d66b9cf53b799c061d0164a0ece5faf8d57ae) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Web tools (`web_search`, `web_fetch`, `http_request`) are direct again, so strict providers such as Groq no longer fail a turn with "attempted to call tool 'web_search' which was not in request.tools" (ADR 0118).
- Updated dependencies [[`80c3382`](https://github.com/AshikNesin/tiny-agents/commit/80c3382932d9764e9fed8b1787382b134939df61)]:
  - @tiny-agents/models@0.4.1

## 1.6.0

### Minor Changes

- [#889](https://github.com/AshikNesin/tiny-agents/pull/889) [`ee6ccb4`](https://github.com/AshikNesin/tiny-agents/commit/ee6ccb42b8c3e2a3b519ca3c3f5a8e77d2b32194) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Bots now see `code_start` directly, next to `exec`, instead of behind the tool directory, so they hand coding work to T3 Code more reliably. `code_read` and `code_list` are removed; the hand-off card shows the same state. The code rules are cut to the judgment calls: write a full brief, and relay T3 Code's questions with `code_send`.

- [#836](https://github.com/AshikNesin/tiny-agents/pull/836) [`d46b200`](https://github.com/AshikNesin/tiny-agents/commit/d46b2002fdfe09ac61aa33ee4a98f1b0c5934a1c) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Coding work is now only handed to T3 Code; the Code page, projects, pull requests, reviews and the GitHub settings are removed. A bot's `code_start` sends one request to your T3 Code orchestrator thread, which chooses the project, the branch, the pull request and the merge, and the result comes back to the chat, task or routine that asked as "Reply from T3 Code". Set the server, the sign-in and the orchestrator thread in Settings, T3 Code. Bots that were tied to a project become ordinary bots. The request text lives in `packages/t3code/src/index.ts`. Existing code projects, their threads, pull request and review records are deleted by the upgrade; the vault keeps any GitHub credentials. The sign-in to T3 Code now renews itself when T3 Code gives a refresh token, and otherwise asks you to sign in again three days before it ends. The prompt's "Today is" line now uses the same default time zone as routines when no time zone is set, instead of the server's.

- [#835](https://github.com/AshikNesin/tiny-agents/pull/835) [`ae397f5`](https://github.com/AshikNesin/tiny-agents/commit/ae397f53a522e0b95c1b1bfaf724970330b4c901) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Claude subscription support and the Amp worker are gone. Bots no longer answer on a Claude Pro or Max plan: the Claude plan account kind, its card in Settings, Models, and the Claude worker on the sandbox are removed, and bots answer through pi on a provider account. The Code page no longer offers Claude Code or Amp as coding agents; code runs in T3 Code or Native. Existing data is moved by `apps/web/drizzle/0061_remove_claude_and_amp.sql`: a bot on a Claude plan model has no model and answers on the default one, a project whose default agent was Claude Code or Amp gets Native, the saved Amp token and each project's Amp project are deleted, and old Claude Code and Amp threads still list but say their coding agent is not connected. The `PLUGINS` variable is no longer read. ADR 0102 records the decision.

- [#888](https://github.com/AshikNesin/tiny-agents/pull/888) [`a6f5c22`](https://github.com/AshikNesin/tiny-agents/commit/a6f5c22857bcdad22efea88c6a27be93fa3daf4d) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Remove the vault egress and SSH-agent proxy, which the app never wired in. `@tiny-agents/sandbox-sdk` drops `./proxy`, `startEgressProxy`, `startSshAgentProxy`, `generateLocalCa` and their types, and the local runtime's `egressProxyUrl` option; `@tiny-agents/sandbox` drops the same re-exports. `@tiny-agents/agent` drops `bindVaultSecretsToProxy` and its types, the `proxy` option of `createVaultToolkit`, the `egressProxy` and `sshAgentProxy` options of `createSandboxToolkit`, and `vault(action: "bind")`, which always failed. `exec` still passes secrets over stdin into a confined `systemd-run` with an egress allowlist.

### Patch Changes

- [#839](https://github.com/AshikNesin/tiny-agents/pull/839) [`d7e45a6`](https://github.com/AshikNesin/tiny-agents/commit/d7e45a61de343cd68bba9e4b12f5f627e4bc94af) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Auto-review is now always on for normal bot conversations whenever a classifier model is configured in Settings → Models (`agentConfig` in `apps/web/src/server/api/bots/bots.conversation.ts`), while outside callers (`outsideCallerConfig`), unattended runs, `askOnly` tools and vault approvals still ask the owner directly. When no classifier model is configured, `createReviewer` (`packages/agent/src/reviewer.ts`) skips review cleanly without warning spam and falls back to asking the owner.

- [#833](https://github.com/AshikNesin/tiny-agents/pull/833) [`74800d6`](https://github.com/AshikNesin/tiny-agents/commit/74800d6f50c8671606f11b17e66072578eba04ae) Thanks [@AshikNesin](https://github.com/AshikNesin)! - When T3 Code is set up and reachable, every code change a bot starts now runs there, from a chat, a routine, a project chat or a task, instead of only complex ones. Native is the fallback: when T3 Code cannot be reached, the change runs here and the bot tells you so. A task's "Code runs" setting now reads Default (T3 Code), Here or T3 Code; choose Here to keep that task's code on this server. The worker is picked by `harnessFor` in `apps/web/src/server/api/code/code.bots.ts`.

- [#842](https://github.com/AshikNesin/tiny-agents/pull/842) [`f504a06`](https://github.com/AshikNesin/tiny-agents/commit/f504a06165794e303b8e87ca82c60fdf4f1d85f6) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A bot now sends about half as much before its first message on every request. The `codemode` prompt section lists toolkits by name and no longer inlines tool signatures (`codemodeInlineBudget` in `packages/agent/src/runtime.ts`; `CODEMODE_INLINE_TOKENS` restores them), so the model gets a signature from `find_tools` when it needs one. The self-improve section (`createSelfImproveCapability` in `packages/agent/src/toolkits/self-improve.ts`) points at the `<instructions>` section instead of repeating the bot's instructions. The guidance for a bot answering another bot (`BOT_MESSAGE_GUIDANCE` in `apps/web/src/server/api/bots/bots.conversation.ts`) states its token cap without asking the bot to be frugal. `tests/server/app/agent/prompt-budget.test.ts` fails when the static part grows past its ceiling.

- [#847](https://github.com/AshikNesin/tiny-agents/pull/847) [`963ac58`](https://github.com/AshikNesin/tiny-agents/commit/963ac5891ce2c795a8bb02fba1fe23ffb5b6f3e5) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Replace the chat header's New chat and Past chats controls with a single continuous thread per bot and an in-place Reset context action (plus `/clear` in the composer). Resetting context appends a native `pi.reset` boundary rendered as a `Context reset` divider with timestamp in the transcript, starts fresh model context while keeping prior history visible above, and clears `per_conversation` vault grants and YOLO mode.
- Updated dependencies [[`d46b200`](https://github.com/AshikNesin/tiny-agents/commit/d46b2002fdfe09ac61aa33ee4a98f1b0c5934a1c), [`ae397f5`](https://github.com/AshikNesin/tiny-agents/commit/ae397f53a522e0b95c1b1bfaf724970330b4c901), [`a6f5c22`](https://github.com/AshikNesin/tiny-agents/commit/a6f5c22857bcdad22efea88c6a27be93fa3daf4d)]:
  - @tiny-agents/models@0.4.0
  - @tiny-agents/sandbox@0.5.0

## 1.5.0

### Minor Changes

- [#790](https://github.com/AshikNesin/tiny-agents/pull/790) [`f667d36`](https://github.com/AshikNesin/tiny-agents/commit/f667d36d256f2be81a0b51a6637d60ef1663f654) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Routines run on a one-minute tick over `next_run_at` instead of a chain of jobs, and post into the bot's chat (ADR 0086; `apps/web/src/server/api/routines/routines.tick.ts`, `routines.fire.ts`). A routine either says its prompt (no model call) or asks the bot, whose final reply lands in the chat; a reply of `NOTHING_NEW` posts nothing. A routine can watch a URL and runs only when it changed, has its own time zone (existing routines keep Asia/Kolkata), can end after a number of runs or on a date, and pauses after three troubled runs in a row. Created from a chat, an `ask` routine runs once as a test and later runs may use only the tools the test used. The plugin channel gains `post` and `startUnattended` (`packages/plugin/src/index.ts`). Migrations 0051 and 0052 drop the job-chain columns and add the new ones.

## 1.4.0

### Minor Changes

- [#781](https://github.com/AshikNesin/tiny-agents/pull/781) [`5ec78c0`](https://github.com/AshikNesin/tiny-agents/commit/5ec78c06c90eeac02633eeef7649ec1d71bb4ff8) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Artifacts belong to the bot and the model edits them with three tools instead of five (ADR 0083; `packages/agent/src/toolkits/artifacts.ts`): `artifact_write` creates or replaces, `artifact_edit` applies exact `old_text`/`new_text` edits, saving the ones that match and showing the closest text for any that fail, and `artifact_read` lists the bot's artifacts or reads a window or the lines matching a search. The server issues short ids (`art_…`), derives how an artifact shows from its filename, and tracks what each chat has seen, so a whole write is refused when the owner changed the artifact after the bot last saw it. Migration 0049 carries stored tool permissions over to the new names.

- [#781](https://github.com/AshikNesin/tiny-agents/pull/781) [`5ec78c0`](https://github.com/AshikNesin/tiny-agents/commit/5ec78c06c90eeac02633eeef7649ec1d71bb4ff8) Thanks [@AshikNesin](https://github.com/AshikNesin)! - `artifact_write` takes `from` instead of `content`: a sandbox path, `attachment:ID` or `artifact:ID@version`, read by the server so the model never retypes a file that already exists, and `artifact_read({id, to})` copies an artifact into the sandbox (`packages/agent/src/toolkits/artifacts.ts`, ADR 0083). Sources that are not UTF-8 text are refused for now.

- [#781](https://github.com/AshikNesin/tiny-agents/pull/781) [`5ec78c0`](https://github.com/AshikNesin/tiny-agents/commit/5ec78c06c90eeac02633eeef7649ec1d71bb4ff8) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Artifacts hold images and other files: `artifact_write({from})` saves a PNG, PDF or any non-text file from the sandbox or an attachment as an `image` or `file` artifact, stored once per hash in `artifact_blobs` (migration 0050). A raw route, `/api/v1/bots/:id/artifacts/:artifactId/versions/:seq/raw`, serves any version's bytes under a sandboxing CSP; the panel shows images from it and offers files as downloads (`packages/agent/src/toolkits/artifacts.ts`, `apps/web/src/server/api/artifacts/artifacts.routes.ts`, ADR 0083).

- [#781](https://github.com/AshikNesin/tiny-agents/pull/781) [`5ec78c0`](https://github.com/AshikNesin/tiny-agents/commit/5ec78c06c90eeac02633eeef7649ec1d71bb4ff8) Thanks [@AshikNesin](https://github.com/AshikNesin)! - HTML artifacts written as fragments get a plain default page, and pages can load Chart.js from `/api/v1/artifact-lib/chart.js` (`apps/web/src/server/api/artifacts/artifacts.frame.ts`). The owner can edit an artifact's source in the panel and save it as a new version (`POST /api/v1/bots/:id/artifacts/:artifactId/versions`), and the bot is told, once per chat that saw it, that the owner changed it (`artifactNotices` in `artifacts.service.ts`, ADR 0083).

- [#764](https://github.com/AshikNesin/tiny-agents/pull/764) [`353ef5c`](https://github.com/AshikNesin/tiny-agents/commit/353ef5c5339c944b4556a79ea2a4760ab723a543) Thanks [@usehoplite](https://github.com/apps/usehoplite)! - Collapse the browser toolkit to code-mode `browser_run`, human-in-the-loop `browser_handoff`, and origin-bound vault tools (`browser_fill_secret`, `browser_enter_code`, `browser_save_secret`, `request_credentials`), retiring the 11 single-action browser tools. Upgrade `browser_run` with `readText`, `scroll`, `waitFor`, tabs, inline screenshots, guarded raw `cdp()`, and a per-chat scratch `store`; add `interactive` and topmost-modal snapshot scoping, OS-wide local browser discovery, stale lock cleanup, and blind browser-to-vault secret capture.

- [#782](https://github.com/AshikNesin/tiny-agents/pull/782) [`a618f25`](https://github.com/AshikNesin/tiny-agents/commit/a618f25ff9da5892e62352c65c9fde4c0345098c) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Bots hand coding work to outside coding agents as well as the sandbox ones, and the app checks the work before reporting it (ADR 0084).
  
  - **Outside workers.** Amp runs a bot's task on its own machines, and T3 Code on your T3 Code server. Add the Amp access token, or the T3 Code server URL and token, under Settings, Projects, Outside workers, and name the Amp project or T3 Code project id in each project's settings. A new worker is one package implementing `CodeWorker` (`packages/code/src/contracts/worker.ts`) and one plugin file.
  - **The finish.** When a bot-started turn ends, the app runs the project's check command, sends a failure back to the worker (`MAX_CHECK_BOUNCES` in `code.finish.ts`), then pushes and opens the pull request. The bot's report carries the check result and the PR link. Turn the PR off per project with **Open a PR when a bot's task finishes**.
  - **Bot tools.** The `code` toolkit is now `code_start`, `code_send`, `code_read`, `code_list` and `code_stop`. `code_status`, `code_models`, `code_resolve` and the `project` toolkit are removed; a project chat uses `code`. `code_start` takes a brief (`goal`, `done_when`, `constraints`, `pointers`), and the task id may be left out of the others.
  - **Projects.** `code_start` accepts `owner/name` or a GitHub URL and adds a repository that is not a project yet. With several projects it uses the one the chat last used.
  - **Finishes.** Each conversation that asked about a task hears its finish.

- [#774](https://github.com/AshikNesin/tiny-agents/pull/774) [`06a2790`](https://github.com/AshikNesin/tiny-agents/commit/06a27904e4a74e64015b7470622fdae769ab65ba) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A chat stops summarizing itself on its own when that does not help (`packages/agent/src/compaction-guard.ts`). A threshold summary waits until the chat has grown by max(1,024 tokens, 5% of its budget) since the last one, and automatic summarizing turns off for the chat, with one warning to the runtime's report, after two summaries in a row leave it at 70% or more of its budget or two in a row fail. Summaries on overflow and on request always run. The budget is the model's context window, capped by the context ceiling (`packages/agent/src/context-ceiling.ts`).

- [#780](https://github.com/AshikNesin/tiny-agents/pull/780) [`86f2814`](https://github.com/AshikNesin/tiny-agents/commit/86f2814e575763ae6dafb1c1048486beb3f8d4e8) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The computer is driven by what is on screen, not by pictures of it (ADR 0082). The fifteen single-action `computer_*` tools are replaced by two: `computer_ax` reads the desktop's accessibility tree as text, with a ref per element, and runs a batch of clicks, fills, keys and window actions in one call, answering with only the lines that changed; `computer_gui` is the screenshot fallback, and its clicks carry the id of the frame their coordinates came from, so nothing is clicked once a window has moved. `computer_fill_secret` and `computer_request_takeover` are unchanged. Reading never asks for approval; closing a window, a closing shortcut and reading the clipboard always ask (`packages/agent/src/toolkits/computer.ts`). An owner who takes over stops a batch that is still running.
  
  A small helper script on the VM does the work (`packages/computer-sdk/src/helper-script.ts`); the desktop stack is now `COMPUTER_STACK_VERSION` v2, so a VM installs the accessibility packages listed in `COMPUTER_PACKAGES` (`packages/computer-sdk/src/vm-setup.ts`) on its next start, and the prebuilt sandbox image must be rebuilt. `@tiny-agents/computer-sdk` gains `computer.ax.observe`, `computer.ax.act`, `computer.capture` and `computer.gui`.
  
  Screenshots small enough for a many-image request are no longer dropped three at a time: a request keeps them until the ceiling in `packages/agent/src/context-trim.ts`, then retires a batch at once, so a desktop run stops rewriting the cached prompt.
  
  The desktop's Chrome now publishes its toolbar and page text, so a page open on the desktop reads as text too. A part of the screen with nothing to read (an icon grid, a canvas) is listed as `pixels only` with the region to zoom into. `computer_ax act` with `recipe: true` returns a confirmed batch aimed by name, ready to run again or to keep with `save_skill`. Fixed: an app started from the desktop tools was given relative config folders, with which Chromium did not open.

- [#777](https://github.com/AshikNesin/tiny-agents/pull/777) [`513a86d`](https://github.com/AshikNesin/tiny-agents/commit/513a86da805ea8fde1e73a0e87ba91feef13f1de) Thanks [@usehoplite](https://github.com/apps/usehoplite)! - Rebuild the tools primitive around a byte-frozen `tools[]` surface, durable universal `codemode`, and cache-safe discovery (ADR 0080): replace mutating `tool_search` and sandbox-only `codemode` with the automatic `tools` capability (`codemode`, `find_tools`, `call_tool`), catalog non-core built-in toolkits and all MCP connections via `modelTools` when `tools` is enabled, propagate non-destructive MCP `readOnly` hints, fence/truncate MCP text output, and project nested tool approvals onto parent tool call rows.

- [#761](https://github.com/AshikNesin/tiny-agents/pull/761) [`780e331`](https://github.com/AshikNesin/tiny-agents/commit/780e33141c4e58c915b345615c6208db77fd0879) Thanks [@usehoplite](https://github.com/apps/usehoplite)! - Rebuild memory around virtual Markdown pages (`USER.md` and `shared/*.md` shared across all bots, `MEMORY.md` and `topics/*.md` per bot) backed by SQLite FTS5 search, write-time secret redaction, optimistic revision concurrency, revision history with one-click undo, background capture, and Dream consolidation. Removed `MemoryCategory` and the legacy flat-memory tools and CRUD routes; existing active `memories` rows lazily seed each bot's `MEMORY.md` on first read.

- [#779](https://github.com/AshikNesin/tiny-agents/pull/779) [`164f096`](https://github.com/AshikNesin/tiny-agents/commit/164f0965d073e1dd3e0eadcae7b1ad04695afda1) Thanks [@AshikNesin](https://github.com/AshikNesin)! - `AgentRuntime.toolSurface(selection)` gives a caller that is not an engine the same tool surface a harness gets: the tools a selection allows, and `run`, which sends one call through the gate (`packages/agent/src/harness-host.ts`). Each listed tool now also says whether it is `readOnly` and `ownerOnly`. This is the socket an MCP bridge uses to lend a bot's tools to an outside assistant (issue 778).

- [#774](https://github.com/AshikNesin/tiny-agents/pull/774) [`2ebee10`](https://github.com/AshikNesin/tiny-agents/commit/2ebee10456d47d38c1d2e19157804989c41a466c) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Skills keep every revision. Each change to a skill's description or instructions bumps `skills.revision` and adds a row to the append-only `skill_revisions` table (migration `0047_skill_revisions` starts existing skills at revision 1). `load_skill` shows the revision, and `save_skill` refuses to update a skill unless it passes the revision it loaded. The owner's text edits carry the revision too (409 when stale), and the Android app sends it when saving a skill. The skill page lists the history with Restore, which writes a new revision with the old text.

- [#769](https://github.com/AshikNesin/tiny-agents/pull/769) [`ad5f8a7`](https://github.com/AshikNesin/tiny-agents/commit/ad5f8a7fd8e9db66b1df9d56a964343f20b2a721) Thanks [@usehoplite](https://github.com/apps/usehoplite)! - Rebuild the sandbox toolkit around `exec` (session snapshots, `yield_ms` auto-backgrounding, middle-out truncation, benign/signal exit notes, untrusted output fencing), `process` (`from_offset` cursor reads, wait/list/kill), `read_file` (line-ranged), `edit_file`, atomic `write_file`, and QuickJS `codemode`, sharing read/edit helpers with `coding.ts`. Add a transport-neutral `SandboxRuntime` (`localRuntime` / `sshRuntime`), a local OS-isolated runtime (`bwrap` on Linux / Seatbelt on macOS) wired as the `local` sandbox place plugin, and a fail-closed host-side HTTP/CONNECT egress and credential proxy.

- [#773](https://github.com/AshikNesin/tiny-agents/pull/773) [`5acfd96`](https://github.com/AshikNesin/tiny-agents/commit/5acfd963a59cefb2e239a7fddb711a213ef8fafc) Thanks [@usehoplite](https://github.com/apps/usehoplite)! - Add Vault v2 improvements (ADR 0079): an ambient `vault_manifest` prompt section with searchable `vault_list`, atomic `field: "login"` (+ optional `include_totp`) browser autofill, risk-tiered auto-allow for host-bound read-only (`GET`/`HEAD`) `api_key` requests, `bindVaultSecretsToProxy` for zero-custody proxy binding, fail-closed rejection of unrecognized `ta_ph_*` placeholders, and multi-encoding (including hex) secret redaction across both the egress proxy and `secretRedactor`.

- [#776](https://github.com/AshikNesin/tiny-agents/pull/776) [`abb77e4`](https://github.com/AshikNesin/tiny-agents/commit/abb77e46a9b6e7a1685f4f7d7097ab97c548aeec) Thanks [@usehoplite](https://github.com/apps/usehoplite)! - Complete Vault v2 proxy custody, tool consolidation, and master-key storage (ADR 0079):
  
  - Add pure-Node X.509 local CA (`generateLocalCa`) and `tlsIntercept: true` HTTPS `CONNECT` credential substitution to `startEgressProxy`, plus host-mediated read-only SSH signing via `startSshAgentProxy` (`SSH_AUTH_SOCK`).
  - Wire TLS CA trust and `SSH_AUTH_SOCK` into `sandbox` `exec`, and add `vault.ref(handle)` (`⟦vault:handle⟧`) exit substitution to `codemode` `sandbox.fetch`.
  - Add the consolidated deferred `vault` tool (`search`, `bind`, `fill`, `request`, `capture`) to `createVaultToolkit`.
  - Add the OS Keychain (macOS) / Secret Service (Linux) / DPAPI (Windows) master-key storage cascade for `SECRETS_KEY` with automatic fallback to `0600` `secrets.json` (`SECRETS_DISABLE_OS_KEYCHAIN=1` to opt out).

### Patch Changes

- [#774](https://github.com/AshikNesin/tiny-agents/pull/774) [`a304067`](https://github.com/AshikNesin/tiny-agents/commit/a3040671f6eb839c8d78359210b1541b8c1e4916) Thanks [@AshikNesin](https://github.com/AshikNesin)! - While the owner holds the browser (they took over in the live view, or `browser_handoff` asked them to), every `browser_run` step that would click, type, navigate, switch or close a tab, or send raw CDP is refused at once with a result saying the owner holds it; reading the page still works. Before, only a script's first such step checked, and it waited inside the 60-second script, so a takeover mid-script was ignored and a step could run late after hand-back. `browser_run` also notes when another chat drove the same tab in the last five minutes (`SHARED_TAB_MS` in `packages/agent/src/toolkits/browser-page.ts`).

- [#785](https://github.com/AshikNesin/tiny-agents/pull/785) [`58abebd`](https://github.com/AshikNesin/tiny-agents/commit/58abebd761cbea6e0bcba9c9e64d0391d562a5e3) Thanks [@AshikNesin](https://github.com/AshikNesin)! - An approval card for a tool the bot runs through `call_tool` names that tool ("wants to update own instructions"), not "call a tool". Its **Always allow** now allows that tool. Before, it saved a permission for `call_tool`, which the gate never checks for the tools it runs, so the bot kept asking.

- [#781](https://github.com/AshikNesin/tiny-agents/pull/781) [`5ec78c0`](https://github.com/AshikNesin/tiny-agents/commit/5ec78c06c90eeac02633eeef7649ec1d71bb4ff8) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A cataloged tool reached through `call_tool` (`packages/agent/src/tools-primitive.ts`) now keeps its result details, so the artifact card and panel auto-open appear again, and the row shows the owner's approval (approved, denied, yolo) as a direct call does.

- [#779](https://github.com/AshikNesin/tiny-agents/pull/779) [`faefb79`](https://github.com/AshikNesin/tiny-agents/commit/faefb790955bfda4f06e911cfff8be5367edb8ff) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A conversation can now be owned as `outside`: driven by a caller that is not tiny-agents, with the owner still reachable (`ConversationOwner` in `apps/web/src/server/api/bots/bots.owner.ts`). It is never an owner turn, so owner-only tools refuse, and the vault asks on every use. `outsideCallerConfig` (`bots.conversation.ts`) compiles a bot's settings for such a caller, without auto-review and without the `questions` toolkit. Each tool spec on the harness tool surface also says whether it is `chatOnly`. ADR 0081.

- [#774](https://github.com/AshikNesin/tiny-agents/pull/774) [`2e4fb8a`](https://github.com/AshikNesin/tiny-agents/commit/2e4fb8a935977e04851bf2f8910078b6a6c2fc44) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The secret redactor (`packages/agent/src/redact.ts`) now also masks a registered value when it is form-encoded (`URLSearchParams`), `encodeURI`-encoded, or JSON-escaped twice. It masks all values in one longest-first pass, so a short secret no longer masks only the front of a longer one that contains it.
- Updated dependencies [[`353ef5c`](https://github.com/AshikNesin/tiny-agents/commit/353ef5c5339c944b4556a79ea2a4760ab723a543), [`86f2814`](https://github.com/AshikNesin/tiny-agents/commit/86f2814e575763ae6dafb1c1048486beb3f8d4e8), [`b006df4`](https://github.com/AshikNesin/tiny-agents/commit/b006df458729cc490560a120f222ee909f47756b), [`ad5f8a7`](https://github.com/AshikNesin/tiny-agents/commit/ad5f8a7fd8e9db66b1df9d56a964343f20b2a721), [`abb77e4`](https://github.com/AshikNesin/tiny-agents/commit/abb77e46a9b6e7a1685f4f7d7097ab97c548aeec)]:
  - @tiny-agents/sandbox@0.4.0
  - @tiny-agents/models@0.3.0

## 1.3.3

### Patch Changes

- Updated dependencies [[`08571b9`](https://github.com/AshikNesin/tiny-agents/commit/08571b99e741580b39d5c167461311482d623df7), [`08571b9`](https://github.com/AshikNesin/tiny-agents/commit/08571b99e741580b39d5c167461311482d623df7)]:
  - @tiny-agents/sandbox@0.3.2

## 1.3.2

### Patch Changes

- Updated dependencies [[`5f7195d`](https://github.com/AshikNesin/tiny-agents/commit/5f7195d270677a7f6c2f4ac793520dd0a87f3009)]:
  - @tiny-agents/sandbox@0.3.1

## 1.3.1

### Patch Changes

- [#633](https://github.com/AshikNesin/tiny-agents/pull/633) [`4ec4594`](https://github.com/AshikNesin/tiny-agents/commit/4ec45946efc623a875374f553223d9afb1826c67) Thanks [@AshikNesin](https://github.com/AshikNesin)! - `createSandboxConnection` now takes a `SandboxMachine` instead of an SSH endpoint (ADR 0054). Wrap an existing endpoint with `sshMachine(endpoint)` for the same behaviour as before. A machine can get its host ready before each dial, which is what a sandbox that starts on demand, such as an AWS Lambda MicroVM, needs. The deprecated `@tiny-agents/agent/sandbox` subpath keeps its old signature.
- Updated dependencies [[`58dc879`](https://github.com/AshikNesin/tiny-agents/commit/58dc879ce89908e77cb4914155a436ebfff1332e), [`4ec4594`](https://github.com/AshikNesin/tiny-agents/commit/4ec45946efc623a875374f553223d9afb1826c67)]:
  - @tiny-agents/sandbox@0.3.0

## 1.3.0

### Minor Changes

- [#560](https://github.com/AshikNesin/tiny-agents/pull/560) [`a64a13c`](https://github.com/AshikNesin/tiny-agents/commit/a64a13cd4b4fdc8027b9b51dfbe1bf75cacb5541) Thanks [@AshikNesin](https://github.com/AshikNesin)! - New connections and skills now reach every bot, including bots you make later, so you no longer switch them on bot by bot. A bot can still turn one off, and a connection's or skill's page has an **Every bot** switch to narrow it to the bots you tick. Bots shared with guests get them too, and project chats get them only when ticked. Connections every bot shares always load on demand, so each adds one short line to a request. Existing setups keep exactly what each bot had: a connection or skill every bot already used becomes shared.

- [#509](https://github.com/AshikNesin/tiny-agents/pull/509) [`7c34436`](https://github.com/AshikNesin/tiny-agents/commit/7c3443651e369eb579b5aa32c30ff7d90a7e4b45) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Code has a third agent, Native, built on the same runtime the chat bots use. It needs a sandbox and a model that runs on pi, and no other setup. A Native thread reads, writes and edits files and runs commands in its working directory on the sandbox, asks before it changes anything unless its permission mode says otherwise, takes a steer or a queued message while it works, and can be stopped, forked, compacted and continued after an error. Settings → Models has a new default, New Code threads, for the model a Native thread starts on.
  
  For developers: `AgentRuntime` gains `cwd` on a conversation's config, `fork`, `compact` and `continueReply`; `@tiny-agents/agent` exports `createCodingToolkit` and `codingSelection`; `@tiny-agents/code/server` exports `createPiHarness` and its `PiPort`; the model catalog has a `code_default` role; and a sandbox `exec` takes an abort `signal`.

- [#586](https://github.com/AshikNesin/tiny-agents/pull/586) [`fbd8ec0`](https://github.com/AshikNesin/tiny-agents/commit/fbd8ec069d5a25b65b3b306cebcb77f9aba60d8d) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Typing `/` at the start of a message lists your skills: in a bot chat (the bot's skills) and in a Code thread whose agent takes skills (Native and Shelley). In a chat the pick is written as `/skill-name ...`, and the bot is told that such a message asks for that skill. In a Code thread the pick joins the message's skills like the **+** menu. Native threads now list skills too, the shared ones plus the repo's `.agents/skills` and `.claude/skills`, and a Native agent reads a repo skill's `SKILL.md` when asked for it by name.

### Patch Changes

- [`aa491b1`](https://github.com/AshikNesin/tiny-agents/commit/aa491b10e52ac4c00abafe8a55b5f83548ff606a) Thanks [@ampagent](https://github.com/ampagent)! - Submitting a bot's credential request with **Save to the vault** on now needs the vault step-up token, because the save path can overwrite the login that is already stored for that site (the same re-confirmation every other vault write asks for). Filling the page without saving is unchanged, and both web and Android clients ask for the password confirmation in the dialog before the request goes out.
  
  The Claude Code engine now enforces the same 150-tool-calls-per-reply cap as the pi engine, so a looping session is refused and stopped instead of running host-side tools forever.
  
  The loopback CDP forwarder that exposes the sandbox browser's DevTools port requires a per-session token header (`x-cdp-token`) generated with Web Crypto at forwarder start: a client without the token gets `403` and its socket closed, so another local process can no longer take over the browser session. The token is known only to the transport that started the forwarder and is passed to its own Playwright connection.

- [#584](https://github.com/AshikNesin/tiny-agents/pull/584) [`2270c83`](https://github.com/AshikNesin/tiny-agents/commit/2270c838920582701bd50ece273b8fef61666b22) Thanks [@AshikNesin](https://github.com/AshikNesin)! - `GateCall.run` is required. An engine that leaves it out no longer compiles, instead of silently skipping the 150-tool-calls-per-reply cap the way the Claude Code engine did before its fix.

- [`493c8d9`](https://github.com/AshikNesin/tiny-agents/commit/493c8d9ea684c2f46bc1ab18ee28be7d7648fad3) Thanks [@ampagent](https://github.com/ampagent)! - Guests stay inside the bots they are shared with when a message names other bots. An @mention from a guest now reaches only the bots that guest can open; the others are dropped without an error, and the mentioned bot reads who actually wrote it (`[From Priya, in Host's chat]`) instead of being told the words are the owner's. A bot whose chat is shared with guests can no longer message, through `message_bot`, a bot those guests cannot see: the send is refused with the reason `shared`, and the roster it is offered lists only the bots every guest of that chat can open. The owner's own chats are unchanged.

- [`e511da5`](https://github.com/AshikNesin/tiny-agents/commit/e511da53df9f14db7849c0cdf861c34e2689baac) Thanks [@ampagent](https://github.com/ampagent)! - Security fixes from the audit. A routine's webhook URL token is no longer written to request logs, error reports or Sentry: hook paths log as `/api/v1/routines/hooks/[redacted]` on every outcome, including 404s and oversized deliveries. A tool that throws on the Claude plan engine has its error scrubbed of registered vault secrets before the model reads it. The auto-review classifier state scrubs first and clips after, so a secret straddling the clip limit no longer reaches the classifier. The Claude worker no longer passes its own `CLAUDE_WORKER_TOKEN` or `CLAUDE_WORKER_PORT` into the Claude Code subprocess environment, or into its git subprocesses; the worker keeps its token for authenticating the app's connection.

- [`493c8d9`](https://github.com/AshikNesin/tiny-agents/commit/493c8d9ea684c2f46bc1ab18ee28be7d7648fad3) Thanks [@ampagent](https://github.com/ampagent)! - MCP connections ask before every tool by default. A server's own `readOnlyHint` and `idempotentHint` annotations no longer let a tool run without the owner's approval or mark it safe to replay; the hints still show on a connection's tool pages, and an owner who wants a tool to run unattended allows it by name as before. Two tools whose names differ only in characters the tool name can't carry, or beyond its 64 characters, no longer share one permission. A server whose tool list never ends is read for at most 50 pages and 500 tools. A conversation whose permissions record is missing asks for every tool instead of running them.

- [`e511da5`](https://github.com/AshikNesin/tiny-agents/commit/e511da53df9f14db7849c0cdf861c34e2689baac) Thanks [@ampagent](https://github.com/ampagent)! - Memory capture no longer loses the oldest owner turns when a conversation backlog exceeds the 24,000-character window: the window now starts at the watermark and the watermark only advances past what was actually captured, so skipped messages are picked up by the next run.
  
  The weekly memory tidy aborts without changing anything if a memory was edited during its model call, instead of overwriting the owner's edit with text derived from the stale snapshot.
  
  Two concurrent `update_instructions` calls can no longer lose an append: the prompt revision and the new prompt are written in one transaction guarded by a conditional update, retried when another writer got there first.
  
  A resumed `update_instructions` call now reports it was interrupted instead of appending the same lines a second time (its replay policy is `unsafe`, like other side-effecting tools).
  
  `list_tasks` now returns only open tasks (`todo` and `in_progress`) when no status filter is passed, matching its description; pass `status: "done"` to see completed tasks.
  
  A detached `run_command` under the egress allowlist keeps running past the call: it is started as its own transient systemd unit (egress-restricted, no runtime cap) instead of being killed with the wrapper the moment the call returns. Detached commands never accept secrets, as before.
  
  tmux session geometry is validated as integers within the documented ranges before it is interpolated into the shell command, so no caller can smuggle a payload through cols or rows.
  
  `search_attachment` with `regex: true` refuses patterns whose alternation under a quantifier is ambiguous (for example `(a|a)*`, `(a|aa)+$`, `((a|a)*)*b`), the classic catastrophic-backtracking shapes the nested-quantifier check missed. Benign alternations like `^(a|b)c$` still work.

- [`e511da5`](https://github.com/AshikNesin/tiny-agents/commit/e511da53df9f14db7849c0cdf861c34e2689baac) Thanks [@ampagent](https://github.com/ampagent)! - Vault credentials stay off plaintext http. `http_request` with a vault handle refuses an `http://` URL up front, and a redirect from `https` to `http` on the same host fails before the credential is sent, instead of leaking it to anyone listening on the wire. Plain `http_request` calls without a vault item are unchanged.
  
  A vault approval card now shows the whole command `run_command` can run (up to 20,000 characters, matching the tool's limit) instead of a 2,000-character prefix, so the owner approves what actually runs.
  
  A guest who answers a bot's `ask_owner` questions is named in the answer the model reads ("Priya (guest) answered your questions"), instead of being presented as the owner's own decision.
  
  A vault value filled into a page is no longer handed to frames whose origin the item does not allow: the fill used to serialize the secret into every frame before checking the allowlist, so a cross-origin iframe could read it. It now reaches only the page's own origin and the origins the item names.
- Updated dependencies [[`aa491b1`](https://github.com/AshikNesin/tiny-agents/commit/aa491b10e52ac4c00abafe8a55b5f83548ff606a), [`54143fb`](https://github.com/AshikNesin/tiny-agents/commit/54143fbd55708fab2684c0f8041189b3e29307df), [`566e80d`](https://github.com/AshikNesin/tiny-agents/commit/566e80df2f2d2ba9ad59d812d5f56170aafd6347), [`dadbaf1`](https://github.com/AshikNesin/tiny-agents/commit/dadbaf1810244339d908e356695882f03b0497f8), [`e511da5`](https://github.com/AshikNesin/tiny-agents/commit/e511da53df9f14db7849c0cdf861c34e2689baac), [`e511da5`](https://github.com/AshikNesin/tiny-agents/commit/e511da53df9f14db7849c0cdf861c34e2689baac), [`7c34436`](https://github.com/AshikNesin/tiny-agents/commit/7c3443651e369eb579b5aa32c30ff7d90a7e4b45), [`e88ecdd`](https://github.com/AshikNesin/tiny-agents/commit/e88ecdd64efc79d8f82b504332b61c3cffd29aa6), [`e511da5`](https://github.com/AshikNesin/tiny-agents/commit/e511da53df9f14db7849c0cdf861c34e2689baac)]:
  - @tiny-agents/sandbox@0.2.0
  - @tiny-agents/claude-worker@0.5.0
  - @tiny-agents/models@0.2.0

## 1.2.1

### Patch Changes

- [#485](https://github.com/AshikNesin/tiny-agents/pull/485) [`e385623`](https://github.com/AshikNesin/tiny-agents/commit/e38562379b141964dcc0dded4c9cfb318de69ff2) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Images entering a conversation are fitted to the model's size limits first: tool results through pi-durable's fit-images extension, and photos the owner sends on submit.

- [#488](https://github.com/AshikNesin/tiny-agents/pull/488) [`e041808`](https://github.com/AshikNesin/tiny-agents/commit/e041808c22c965d9fd8c0a0a12ff56079168a1c3) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A tool call waiting on you (an approval card, questions, a sign-in or code sheet) now parks instead of holding a process wait: your answer wakes it through a durable signal, and an expiring card wakes at its deadline. After a restart the waiting counts, badges and pushes are right at once, without re-running the waiting calls.

- [#486](https://github.com/AshikNesin/tiny-agents/pull/486) [`6ca8b3d`](https://github.com/AshikNesin/tiny-agents/commit/6ca8b3d22e898b5f4370c6bc73ad4d5d7b57fcf3) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A bot's message waiting in the queue survives the owner pressing Stop and is answered by the next run, instead of being dropped as unanswered.

- [#483](https://github.com/AshikNesin/tiny-agents/pull/483) [`20f32d8`](https://github.com/AshikNesin/tiny-agents/commit/20f32d8bc1f3b1c3f4cf6fd4899ce6f9092b2cc8) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Runs on pi-durable, pi-ai and chord 1.6.0. Chat streams render from the conversation view instead of the removed event stream, and a reply that a crash or the restart limit cut off says so in words.

- [#478](https://github.com/AshikNesin/tiny-agents/pull/478) [`2870261`](https://github.com/AshikNesin/tiny-agents/commit/2870261fd61ba1910258bc72144a0aa24f8155c1) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Client and server now share one copy of the rules they used to mirror: the question answer limit and the skip-reply marker (`@tiny-agents/agent/wire`), the routine schedule math (`apps/web/src/shared/routines-schedule.ts`) and the login and setup form schemas. Storage folders report `lastModified: null` instead of a 1970 date. `Layout` takes `chrome={false}` to drop its sidebar and mobile bar, and `Form` and `FormField` type their resolver and bound input without casts.

- [#478](https://github.com/AshikNesin/tiny-agents/pull/478) [`2870261`](https://github.com/AshikNesin/tiny-agents/commit/2870261fd61ba1910258bc72144a0aa24f8155c1) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The live browser and computer routes look the target up before reading the body, so a request bad on both counts is always 404. Upload extraction no longer reads `VITEST`: the runner is a port (`setExtractRunner`) the server test setup sets to in-process. `scripts/` is under the server typecheck and the typecheck coverage guard. The test SSH server types its SFTP stream with ssh2's `SFTPWrapper`, and now sends real SFTP attributes and REALPATH names. The agent's browser-safe `wire` subpath has a path alias like `peer-envelope`'s.
- Updated dependencies [[`c341801`](https://github.com/AshikNesin/tiny-agents/commit/c341801dc6a04579e30cec364f8b608e6552c507), [`feab2c2`](https://github.com/AshikNesin/tiny-agents/commit/feab2c2102bcc0022e5ff24cbcb6bd09f43bc6c7), [`20f32d8`](https://github.com/AshikNesin/tiny-agents/commit/20f32d8bc1f3b1c3f4cf6fd4899ce6f9092b2cc8), [`2870261`](https://github.com/AshikNesin/tiny-agents/commit/2870261fd61ba1910258bc72144a0aa24f8155c1)]:
  - @tiny-agents/sandbox@0.1.2
  - @tiny-agents/models@0.1.2

## 1.2.0

### Minor Changes

- [#397](https://github.com/AshikNesin/tiny-agents/pull/397) [`c69d75a`](https://github.com/AshikNesin/tiny-agents/commit/c69d75a6dca03ec2f8123a75bc217e5d897baa3f) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Quiet bots (issue [#396](https://github.com/AshikNesin/tiny-agents/issues/396)): a new `message_owner` tool is how a bot speaks when you didn't start the turn. A routine run pushes only what it sends with it, so a run with nothing new stays silent. After a Code hand-off's result or another bot's reply lands in a chat, the bot's own words fold away with its thinking and only what it sent shows, with a "Bot messages" push when you're away. Replies to your own messages are unchanged.

### Patch Changes

- [#469](https://github.com/AshikNesin/tiny-agents/pull/469) [`3c1db08`](https://github.com/AshikNesin/tiny-agents/commit/3c1db0887d400997468b07e9b6eaf16680310cb7) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Chat: a message sent just before a bot asks questions now dismisses them, instead of waiting as "Steering" until the questions are answered. A failed tool call says "failed" beside its label. Chat previews keep underscores inside names. On a phone, Chats with no bots yet shows the menu button. Notifications on a fresh server show the phone app, not an unset Pushover.

- [#409](https://github.com/AshikNesin/tiny-agents/pull/409) [`e45ffb6`](https://github.com/AshikNesin/tiny-agents/commit/e45ffb6924bc46ada05a30c1ed97dbc28fa4c47d) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Messages that queue while a bot is replying (your follow-ups, hand-off results, other bots' replies) are now answered together in one run instead of one run each, which saves a model request per extra message (issue [#396](https://github.com/AshikNesin/tiny-agents/issues/396)). Each queued message still gets the shared reply, and a batch you wrote in is never folded away as a quiet turn.

- [#328](https://github.com/AshikNesin/tiny-agents/pull/328) [`1ee7dc6`](https://github.com/AshikNesin/tiny-agents/commit/1ee7dc6c5eb2bafb0a0ad331f7009c41729616fa) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Bots send less to the model on every request. A long chat is now summarized once its context passes about 150k tokens on every model, instead of only near the model's full window, so on a 1M-token model a single request no longer grows toward a million tokens (`CONTEXT_CEILING_TOKENS`, applied through pi-durable's per-model compaction overrides). A browser or computer session's old screenshots are no longer re-sent with each later step: only the newest three go out, and older ones drop ten at a time so the provider's prompt cache keeps working between drops (the chat still shows every screenshot, and images the owner attached are never dropped). The bots roster in the prompt no longer says which bots are "working right now", which re-sent the whole roster into the transcript every time any bot started or stopped a reply; `message_bot` still says when a message is queued. Side-calls (chat titles, memory capture) pass their prompt through the secret redactor, like tool results and logs do.

- [#335](https://github.com/AshikNesin/tiny-agents/pull/335) [`1356b41`](https://github.com/AshikNesin/tiny-agents/commit/1356b41e299fa1966ea36231134c380d58b53dbd) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Memory costs fewer tokens and dedupes better. A memory a chat learns itself (its background capture, or "remember" in that chat) no longer re-sends the whole "What you remember" block into that chat, which already holds the fact; a memory from anywhere else, or any removal, still refreshes it on the next message, and a new chat starts from the full set. The capture prompt names current memories by short refs (m1, m2) instead of 36-character ids, and clips the bot's replies to 500 characters of context instead of 1,500. "The owner prefers pnpm." and "the owner prefers pnpm" are now the same memory.

- [#322](https://github.com/AshikNesin/tiny-agents/pull/322) [`5eab443`](https://github.com/AshikNesin/tiny-agents/commit/5eab443f183191bd98717246038c2712c482faeb) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Phone notifications over Web Push (issue [#306](https://github.com/AshikNesin/tiny-agents/issues/306)), with no setup on the server.
  
  - **A Web Push channel beside Pushover.** The server makes its own VAPID key on first use and sends each registered device an end-to-end encrypted push (RFC 8291, RFC 8292) through Google's FCM on phones with Play services. No Firebase account, relay or env var.
  - **Devices.** `GET /notifications/vapid-key` and `/notifications/devices` (register, list, test, remove; owner only). Endpoints must be https and public. A device the push service forgot is revoked; one that keeps failing shows as failing.
  - **Approve from the notification.** Approval pushes carry the chat card's buttons for the app to show: Approve, Deny and Always allow for a tool, Approve, Deny and For this chat (when grantable) for a vault use.
  - **Taken back when answered.** Answering an approval or question anywhere takes its push off the phone; a reminder replaces the first push instead of stacking.
  - **Settings → Notifications** lists the phones with a test and remove each, and a switch for the whole channel.
  - `@groot/core`: `NotificationHub` fans each notification out to every channel, each with its own pipeline and log row; channels get the tag, event, path and buttons of what they send and an optional `dismiss(tag)`.

- [#324](https://github.com/AshikNesin/tiny-agents/pull/324) [`8d04d53`](https://github.com/AshikNesin/tiny-agents/commit/8d04d532d4813ae936a0880b26e68776d6bb06f4) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Routines: each run starts a fresh conversation instead of re-sending every earlier run's history with each request, which made frequent routines cost far more than their own work. A run's prompt quotes the routine's three latest results instead, a fire while the previous run is still working is skipped, and a run has a 500k-token budget: past it the Tool gate refuses tool calls so the model wraps up, at 1.5x the run is stopped, and the run is recorded blocked. Each run's token spend is stored and shown on the Routines page. The agent runtime gains `CapabilitySelection.budgetTokens` and `usedTokens(ref)`.

- [#337](https://github.com/AshikNesin/tiny-agents/pull/337) [`0be5adf`](https://github.com/AshikNesin/tiny-agents/commit/0be5adf079db95fc0d1f2a5f868e21cf115467be) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Two more cost guards. One reply may now make at most 150 tool calls, through all its tool rounds: past that the Tool gate refuses calls so the model wraps up, and a reply that keeps calling 20 more is stopped (the Claude plan keeps its own `maxTurns`). And a message one bot sends another (`message_bot`) now runs in a fresh conversation of the target's own, unattended and with a routine run's 500k-token budget, instead of in the target's chat with its whole history: answering no longer re-sends that history, and a routine that messages a bot can no longer escape its own budget that way. The reply is still relayed into the sender's chat; the target's chat no longer shows the exchange, and the target answers from the message alone. Owner @mentions still go to the target's chat. `bot_messages.own_conversation` marks these conversations.

- [#338](https://github.com/AshikNesin/tiny-agents/pull/338) [`524e964`](https://github.com/AshikNesin/tiny-agents/commit/524e96409f3d9b49b3ca105ff62cdee31919e978) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A reply that hit a run limit now says so. A tool call the gate refused for the token budget or the 150-call cap is marked on its row (`limit`), and the turn's Finished reply carries `stoppedBy`. A routine run stopped by the tool-call cap is recorded as blocked with the reason, instead of succeeding on partial output, and a bot-to-bot message that hit a limit before saying anything tells the asking bot which limit, instead of "(no reply)".
- Updated dependencies [[`371f074`](https://github.com/AshikNesin/tiny-agents/commit/371f074ef88bdc69d67e8ba9de5472643b6583ac), [`190dede`](https://github.com/AshikNesin/tiny-agents/commit/190dedebb005421039ab584d3dc44e630ae44990)]:
  - @tiny-agents/claude-worker@0.4.4
  - @tiny-agents/sandbox@0.1.1
  - @tiny-agents/models@0.1.1

## 1.1.0

### Minor Changes

- [#265](https://github.com/AshikNesin/tiny-agents/pull/265) [`393dd71`](https://github.com/AshikNesin/tiny-agents/commit/393dd71934f643d83303f57467f54e90318a9b76) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Claude plan: the transcript lives in the agent store, and sends behave as they do on pi (ADR 0018).
  
  - **Durable transcript:** each message and reply is an entry of the bot's own conversation in `agent.db`, not a JSON file beside it. On the first start after the upgrade, `<agent.db>.claude.json` is imported once and renamed `.claude.json.imported`; a file that cannot be read is left as it is and logged.
  - **Sends:** a send returns as soon as it is stored instead of when the reply ends, a retried send is not added twice, and a message sent while Claude replies waits above the composer (withdraw it there) and is answered next.
  - **Stop and pauses:** a stopped reply stays stopped, Stop also ends the Claude Code process on the sandbox, a usage pause keeps your message and frees the worker for the next turn, and a reply with nothing in it still counts as finished.
  - **Restarts:** after an app restart a Claude plan chat shows its own transcript right away.
  - **Long waits:** a tool call waiting for your approval, answer or sign-in no longer times out after two minutes on the worker.

- [`4919164`](https://github.com/AshikNesin/tiny-agents/commit/4919164bb2f3061d45b0635eabba20b5e380e28d) Thanks [@claude](https://github.com/claude)! - The computer's Chrome and the Browser feature now use the same Chrome profile.
  
  - **One profile, two views:** Chrome opened on a desktop (the menu, the Web Browser launcher, `computer_open_app`) opens the browser profile of the same key (`shared`, or a bot's own). A site you sign into in either one is signed in in the other, along with history, bookmarks and extensions.
  - **Handoff:** Chrome lets only one running browser use a profile. Opening Chrome on the desktop closes the bot's browser on that profile, and the bot's next browser call closes the desktop's Chrome and reopens it in the Browser panel. Cookies are saved on each handoff.
  - **Reset:** resetting a browser profile also closes the desktop's Chrome on it.

### Patch Changes

- [#267](https://github.com/AshikNesin/tiny-agents/pull/267) [`3835981`](https://github.com/AshikNesin/tiny-agents/commit/383598107f6c3b6d799f8897a950b58cad16360d) Thanks [@AshikNesin](https://github.com/AshikNesin)! - `AgentRuntime`: the Claude plan's account calls move to `runtime.claudePlan` (rewrite step 2.5, no behavior change).
  
  - **Moved:** `claudeCodeStatus()` is now `claudePlan.status()`, `claudeCodeAccount()` is `claudePlan.account()`, and `prepareClaudeCode()` is `claudePlan.prepare()`. They return what they returned before.
  - **Inside the package:** the runtime calls engines only through `AgentEngine`. What every conversation has whichever engine runs it (create, configure's agent and permissions, YOLO, attachment ids, the reply-task graph) is the runtime's conversation store.

- [#236](https://github.com/AshikNesin/tiny-agents/pull/236) [`b5dcf5d`](https://github.com/AshikNesin/tiny-agents/commit/b5dcf5df004bd1294a853ee120c5e0032dc55f78) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Claude plan: raise the per-reply turn limit and make it a setting.
  
  - **Default:** Claude Code's `maxTurns` goes from 30 to 100, so browser tasks no longer stop with "Reached maximum number of turns (30)".
  - **Settings → Models → Claude plan → Max turns:** set 1 to 1,000, or tick **No limit** (opt-in) to run Claude Code without `maxTurns`. It applies from the next message, with no release: the worker restarts an idle Claude process with the new limit and resumes the conversation.
  - **Error:** running out of turns now says where to raise the limit.

- [#270](https://github.com/AshikNesin/tiny-agents/pull/270) [`02f4b87`](https://github.com/AshikNesin/tiny-agents/commit/02f4b87e62bb73aad5c82b27aabcb699c8579b01) Thanks [@AshikNesin](https://github.com/AshikNesin)! - New package `@tiny-agents/models`: provider accounts and their models, on pi-ai only (rewrite step 3.3, no behavior change).
  
  - **Moved:** provider kinds and templates, discovery, test calls, `buildProviders` and the Model catalog (`ModelCatalog`, `createModelCatalog`) leave `@tiny-agents/agent` for `@tiny-agents/models`, with the model types they use (`CatalogModel`, `ProviderKind`, `ProviderStatus`, `ProviderSummary`, `ModelRole`, `ModelRoute`, `ModelUnavailableReason`, `AgentEngineKind`).
  - **Boundary:** the package imports neither pi-durable nor `@tiny-agents/agent`; lint R11 fails the build if it does.
  - **`@tiny-agents/agent`:** depends on `@tiny-agents/models`, and its root still exports every name it exported before, re-exported from `@tiny-agents/models` and marked `@deprecated`. Import them from `@tiny-agents/models` instead.

- [#278](https://github.com/AshikNesin/tiny-agents/pull/278) [`2677cc6`](https://github.com/AshikNesin/tiny-agents/commit/2677cc6fddbc652e02bc17cd89ac64c9df690a78) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Auto-review no longer counts a guest's messages as the owner's (security fix, S6). In a shared bot's chat a turn a guest started always shows its approval card, and the classifier reads only the owner's own messages, the same rule YOLO mode applies (`fromOwner` in `policy.ts`). `ToolGate` and `AgentRuntime.open` take an `ownerUserId` option for this; without one, no message with an author counts as the owner's. `ownerMessages()` now takes the owner's user id as its second argument.

- [#278](https://github.com/AshikNesin/tiny-agents/pull/278) [`2677cc6`](https://github.com/AshikNesin/tiny-agents/commit/2677cc6fddbc652e02bc17cd89ac64c9df690a78) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Close the rest of the SSRF gaps (security fix, S7 follow-up).
  
  - **Browser:** a new navigation guard (`navigationGuard`, one browser-level DevTools session per browser) checks every main-frame request of an agent's tab before it is sent, for the tab's whole life, and of every popup such a tab opens. A meta refresh, a script setting `location`, a click and `window.open` to a private address are now refused, as redirect hops already were, and a name that resolves to a private address (`127.0.0.1.nip.io`) is refused too. Both transports pass the guard to `pageSession` (new `guard` option); `navigate` refuses to run without one. Tabs no agent holds are not guarded, nor are subframes and subresources.
  - **Addresses:** `isPrivateAddress` (and so `checkPublicUrl` and `http_request`'s DNS check) also refuses 192.0.0.0/24, 192.0.2.0/24 and 198.18.0.0/15, IPv6 site-local and multicast, local-use NAT64, and IPv6 forms that embed a private IPv4: compatible (`::127.0.0.1`), SIIT, NAT64 and 6to4. Zone ids are ignored.
  - **`http_request`:** a redirect's body is released before the too-many-redirects error, closing a pinned agent never leaves an unhandled rejection, and `createWebToolkit`'s `fetch` option is now TinyFish's only: every `http_request` goes through `sendPinned` (default `pinnedFetch`).
  - **Auto-review:** when the owner's id can't be looked up, the call shows its approval card instead of failing.

- [#278](https://github.com/AshikNesin/tiny-agents/pull/278) [`2677cc6`](https://github.com/AshikNesin/tiny-agents/commit/2677cc6fddbc652e02bc17cd89ac64c9df690a78) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Close three SSRF gaps (security fix, S7).
  
  - **`checkPublicUrl`** (`@tiny-agents/sandbox`) classifies a host by what it is: an IP literal goes through `isPrivateAddress`, so CGNAT (`100.64.0.0/10`), IPv4-mapped IPv6 (`[::ffff:127.0.0.1]`, also in its hex form `[::ffff:7f00:1]`), multicast and `[::]` are now refused, and a name is only refused when it is local (`localhost`, `localhost.`, `.localhost`, `.local`, `.internal`), so `10.example.com` is allowed again. `isPrivateAddress` also recognizes the hex form of a mapped address.
  - **Browser navigation** checks each redirect hop of the main frame before its request is sent (DevTools `Fetch` interception during `navigate`), instead of after the page loaded, so a refused hop never reaches the private address. The error is the same: `Blocked: the page redirected to a private address (host).`
  - **`http_request`** (`@tiny-agents/agent`) resolves each hop's host once, checks every address, and connects only to those addresses (a pinned lookup on an `undici` agent), so a second DNS answer can't swap in a private one. `createWebToolkit` takes a `sendPinned` option for tests, and `pinnedFetch` is exported.

- [#271](https://github.com/AshikNesin/tiny-agents/pull/271) [`9c8c673`](https://github.com/AshikNesin/tiny-agents/commit/9c8c6732f5b5434e1d8b7e7c471f09b9503f7bf1) Thanks [@AshikNesin](https://github.com/AshikNesin)! - New package `@tiny-agents/sandbox`: the sandbox VM layer without pi-durable (rewrite step 3.4, no behavior change).
  
  - **Moved:** the SSH connection (`ssh/`), terminal tabs (`terminal/`), the browser and computer session managers and their transports (local Chromium, remote CDP, X11), the browser and computer VM setup scripts, `createForwardingServer`, the in-process test SSH server, the public-URL guards and the vault's pi-durable-free pieces (`SecretValue`, `VaultTargetMovedError`) leave `@tiny-agents/agent` for `@tiny-agents/sandbox`. Subpaths: `./terminal`, `./browser`, `./computer`, `./testing`.
  - **Boundary:** the package imports neither pi-durable nor `@tiny-agents/agent`; lint R11 now covers it as well as `@tiny-agents/models`.
  - **`@tiny-agents/agent`:** depends on `@tiny-agents/sandbox`; the browser, computer and sandbox toolkits stay here and drive it. `./sandbox`, `./terminal`, `./browser` and `./computer` still export every name they exported before, and the root still exports `SecretFillField`, `checkPublicUrl` and `isPrivateAddress` and `./testing` `startFakeSandboxServer`, all re-exported from `@tiny-agents/sandbox` and marked `@deprecated`. Import them from `@tiny-agents/sandbox` instead. `SecretValue` and `VaultTargetMovedError` stay on the root as part of the vault port.
- Updated dependencies [[`393dd71`](https://github.com/AshikNesin/tiny-agents/commit/393dd71934f643d83303f57467f54e90318a9b76), [`b5dcf5d`](https://github.com/AshikNesin/tiny-agents/commit/b5dcf5df004bd1294a853ee120c5e0032dc55f78), [`02f4b87`](https://github.com/AshikNesin/tiny-agents/commit/02f4b87e62bb73aad5c82b27aabcb699c8579b01), [`2677cc6`](https://github.com/AshikNesin/tiny-agents/commit/2677cc6fddbc652e02bc17cd89ac64c9df690a78), [`2677cc6`](https://github.com/AshikNesin/tiny-agents/commit/2677cc6fddbc652e02bc17cd89ac64c9df690a78), [`2677cc6`](https://github.com/AshikNesin/tiny-agents/commit/2677cc6fddbc652e02bc17cd89ac64c9df690a78), [`9c8c673`](https://github.com/AshikNesin/tiny-agents/commit/9c8c6732f5b5434e1d8b7e7c471f09b9503f7bf1), [`d93a971`](https://github.com/AshikNesin/tiny-agents/commit/d93a971495499fd3d927895f13eacdbb89a1deaf)]:
  - @tiny-agents/claude-worker@0.4.3
  - @tiny-agents/models@0.1.0
  - @tiny-agents/sandbox@0.1.0

## 1.0.1

### Patch Changes

- [#231](https://github.com/AshikNesin/tiny-agents/pull/231) [`42a17f2`](https://github.com/AshikNesin/tiny-agents/commit/42a17f2a58bb901bb30d43998a922fe9ae64ccd4) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The Claude plan lists its models from Claude Code instead of a hardcoded list.
  
  - **Worker:** a new `models` request asks the signed-in Claude Code for its model list (the Agent SDK's `initializationResult().models`) without sending a prompt.
  - **Discovery:** each model is saved under the id its alias resolves to (`claude-opus-5-5`) and named from pi-ai's catalog. A new account starts on the `opus`, `sonnet` and `haiku` aliases until Claude Code is signed in.
  - **Settings:** the Claude plan card can check again and add the models Claude Code lists.

- [#232](https://github.com/AshikNesin/tiny-agents/pull/232) [`1ac44ab`](https://github.com/AshikNesin/tiny-agents/commit/1ac44ab686f414d20cc268d80fc58652a25fb87e) Thanks [@AshikNesin](https://github.com/AshikNesin)! - No hardcoded Claude models: the Claude plan and the Code page use only what Claude Code lists for your subscription.
  
  - **Settings:** a new Claude plan account connects with no models until Claude Code is signed in. "Check again" adds each model Claude Code lists, so a new model appears without adding it by hand. The `opus` / `sonnet` / `haiku` fallback is gone.
  - **Code page:** the Claude Code picker offers the Claude plan account's models (full ids, versioned names) instead of a fixed Opus / Sonnet / Haiku list. With none saved, it shows what Claude Code's sessions report.
- Updated dependencies [[`42a17f2`](https://github.com/AshikNesin/tiny-agents/commit/42a17f2a58bb901bb30d43998a922fe9ae64ccd4)]:
  - @tiny-agents/claude-worker@0.4.2

## 1.0.0

### Major Changes

- [#213](https://github.com/AshikNesin/tiny-agents/pull/213) [`8d784a2`](https://github.com/AshikNesin/tiny-agents/commit/8d784a23e3e508fdaab434ea631d2adeda2acab3) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Models are owner data (issue [#179](https://github.com/AshikNesin/tiny-agents/issues/179), ADR 0016).
  
  - **Provider accounts and models are database rows.** Each account has a kind (Anthropic, OpenAI Chat, OpenAI Responses, Gemini, Cloudflare AI Gateway, Claude plan) and a key kept as an `app` vault item. Changes apply without a restart.
  - **Bots point at a model row**, not a string. The `custom:` and `claude-code/` id forms and the "primary provider" are gone. A bot without a model runs on the default model.
  - **Model roles** (`bot_default`, `memory_capture`, `chat_title`, `vision`, `classifier`) replace `DEFAULT_MODEL`, `MEMORY_CAPTURE_MODEL`, `CHAT_TITLE_MODEL`, `VISION_*` and `CLASSIFIER_MODEL`, and the hardcoded title, vision and classifier defaults.
  - **The Claude plan is a provider account.** It replaces `CLAUDE_CODE_ENGINE_ENABLED` and `CLAUDE_CODE_ENGINE_FALLBACK`; its fallback is a model.
  - **`@tiny-agents/agent`.** `AgentRuntime.open` takes `modelConfig` and `credentials` instead of `env` and `provider`; `applyModelConfig` replaces them while running. `ModelInfo` is `CatalogModel`; `createClassifier` and `createTranscriber` read roles from the runtime's catalog.
  - **Breaking.** `AI_PROVIDERS`, provider `*_API_KEY`s, `CLOUDFLARE_*`, `GATEWAY_*` and the variables above are no longer read. Set models up again; existing bots run on the default model until you pick one.

### Minor Changes

- [#213](https://github.com/AshikNesin/tiny-agents/pull/213) [`8d784a2`](https://github.com/AshikNesin/tiny-agents/commit/8d784a23e3e508fdaab434ea631d2adeda2acab3) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Settings → Models (issue [#179](https://github.com/AshikNesin/tiny-agents/issues/179), slice 4).
  
  - **Add models.** Connect a provider from a template or by kind, check which models its endpoint lists and keep the ones you want; or add a single model by id, test it, and add it. Keys go straight into the vault.
  - **Accounts and models.** Status, key hint, enable and disable, check again, edit the endpoint or key, delete (confirming first, then moving the bots that use it), per-model Test, and the Claude plan's fallback model.
  - **Default models.** Pick the model for new bots, memory capture, chat titles, image transcription and auto-review.
  - **Safe by default.** Creating, editing and deleting an account need step-up; discovery refuses private addresses unless the account allows them, follows no redirects and caps size and time; no route returns a key.
  - **`@tiny-agents/agent`.** `discoverModels`, `resolveCapabilities`, `PROVIDER_TEMPLATES` and `testModelCall` for the app's routes.

- [#213](https://github.com/AshikNesin/tiny-agents/pull/213) [`8d784a2`](https://github.com/AshikNesin/tiny-agents/commit/8d784a23e3e508fdaab434ea631d2adeda2acab3) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Vault items have an audience (issue [#179](https://github.com/AshikNesin/tiny-agents/issues/179), slice 2; ADR 0015).
  
  - **`app` items.** A secret the server uses itself, such as a model provider's key. Bots never list or use it; only the new `provider` sink resolves it, for a host the item lists. Successful uses aren't audited, and the value is cached in memory for up to five minutes.
  - **Policy binding.** A local item is bound to a digest of its policy (audience, origins, hosts, injection). Edits through the Vault UI re-seal it; widening an item's hosts in the database directly leaves its value unreadable.
  - **Vault page.** App items appear under "Used by the app" and can't be edited or deleted there.
  - **Breaking.** Local vault items stored before this change don't open: re-enter them.

### Patch Changes

- [#218](https://github.com/AshikNesin/tiny-agents/pull/218) [`56ada98`](https://github.com/AshikNesin/tiny-agents/commit/56ada985d0014bbaeea7c04ff1dd09e9a78d8d2f) Thanks [@AshikNesin](https://github.com/AshikNesin)! - **Test** on a classifier model (Jev, Clef) in Settings → Models now makes one real classify call. It used to try a chat completion and always failed with "The model can't run (missing)", even though auto-review on the same model worked.

- [#220](https://github.com/AshikNesin/tiny-agents/pull/220) [`9f7db2a`](https://github.com/AshikNesin/tiny-agents/commit/9f7db2a01b2008d521aa9bfa2e77ab4270cea9a7) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A gateway custom provider's model added by id (e.g. `custom-zai-coding-plan/glm-5.3`) no longer fails with an upstream's raw 404 page:
  
  - It goes to the custom provider's own gateway URL even before the provider is set up.
  - Its row in Settings → Models says when the provider isn't set up or has no base path.
  - **Custom providers** opens with the slug filled in.
  - Test explains an upstream 404 as a missing or wrong base path.

- [#217](https://github.com/AshikNesin/tiny-agents/pull/217) [`e7ef2e4`](https://github.com/AshikNesin/tiny-agents/commit/e7ef2e4abfd913cc54e6cdf312113c8e58b5611e) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Models fixes from real use against Cloudflare AI Gateway (issues [#215](https://github.com/AshikNesin/tiny-agents/issues/215), [#216](https://github.com/AshikNesin/tiny-agents/issues/216)).
  
  - **Custom providers on the gateway ([#216](https://github.com/AshikNesin/tiny-agents/issues/216)).** A gateway account lists the custom providers configured in the gateway (slug and base path, e.g. `custom-zai-coding-plan`, `api/coding/paas/v4`). Their models appear beside Claude and the TypeSafe classifier in the same account, discovered through the gateway, and run on its token. Add them when connecting or from the card's **Custom providers**.
  - **Claude Sonnet 5.5 and Opus 5.5 work.** Calls without a thinking level (Test, chat titles, memory capture) no longer send `thinking: disabled`, which these models refuse.
  - **Clearer gateway models.** Workers AI catalog models are named `… (Workers AI)`; Test explains a missing BYOK key or Unified Billing credits (402) and a Workers Paid-only model (403).
  - **Settings → Models ([#215](https://github.com/AshikNesin/tiny-agents/issues/215)).** Reset stays inside the Default models card, and every model picker (default models, the Claude plan fallback, moving bots, the bot's model) is searchable.
- Updated dependencies [[`56ada98`](https://github.com/AshikNesin/tiny-agents/commit/56ada985d0014bbaeea7c04ff1dd09e9a78d8d2f)]:
  - @tiny-agents/claude-worker@0.4.1

## 0.5.0

### Minor Changes

- [#180](https://github.com/AshikNesin/tiny-agents/pull/180) [`1c4f612`](https://github.com/AshikNesin/tiny-agents/commit/1c4f612e91ce5e9aebc0eee5c2d28157b9d01800) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Bots can create a new bot when the owner asks (issue [#149](https://github.com/AshikNesin/tiny-agents/issues/149)): `create_bot` in the
  new `bot-builder` capability takes a name, a description, instructions and an
  optional model (the creating bot's by default). It always waits for the
  owner's approval, and is refused in routine runs, in turns started by another
  bot and in chats shared with guests. The approval card lists the new bot's
  description, model and full instructions. The input is checked with the New
  bot dialog's own schema, so a blank name is refused (`invalid`) with the
  dialog's message.

## 0.4.0

### Minor Changes

- [#187](https://github.com/AshikNesin/tiny-agents/pull/187) [`83ae1fd`](https://github.com/AshikNesin/tiny-agents/commit/83ae1fd3a967a9625171681c9d4059b3b3f65b47) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Every environment read goes through a validated env module, and lint rule R3
  (`repo/no-raw-env`) fails any other `process.env` read with a message naming
  `appEnv()`, core `env` and the schema.
  
  - `@tiny-agents/agent` no longer reads `process.env`. `AgentRuntime.open` and
    `ClaudeCodeEngine` read the `env` they are given (default empty), and
    `aiProviderIds`, `primaryProviderId`, `isGatewayConfigured`,
    `createProviderModels`, `registerGatewayCustomProviders`,
    `assertNoClaudeOauthToken`, `createClassifier` and `createTranscriber` take
    `env` as a required argument. The Node entry passes `process.env`.
  - `@tiny-agents/claude-worker`: `readClaudeAuth`, `requireSubscriptionLogin`
    and `createSdkQueryFactory` take `env` as a required argument, and
    `createClaudeWorkerServer` defaults it to empty. The worker's entry passes
    `process.env`.
  - `@groot/web`: the sandbox, browser, computer, TinyFish, TZ, SECRETS_KEY and
    Claude plan variables join the `appEnv()` schema, and the app reads them,
    SHELLEY_URL, ORIGIN and NODE_ENV only through `appEnv()` or core `env`.

### Patch Changes

- [#196](https://github.com/AshikNesin/tiny-agents/pull/196) [`75fbeb5`](https://github.com/AshikNesin/tiny-agents/commit/75fbeb5d0967630ae0a2465821d693648303ac9a) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Deleting a bot releases everything it owned, listed in one table.
  
  - `@tiny-agents/agent`: `BrowserSessions.close(target, { wipeProfile: true })`
    wipes the profile even when no browser has it open. It removes the local
    profile dir, then calls the transport's new optional `wipe(profileDir)`
    (the sandbox VM transport deletes its copy there). `BrowserTransport` is
    now a callable interface carrying `wipe`, and `BrowserSession.wipeProfile`
    is gone. A failed wipe on the VM now fails the close instead of passing
    silently. An open that starts while a close is running waits for it, so a
    wipe never deletes the profile of a browser that is launching. A close
    clears the profile's last open error.
  - `@groot/web`: every per-bot resource has one entry in `BOT_RESOURCES`
    (`apps/web/src/server/api/bots/bot-resources.ts`), and `deleteBot` runs
    them all. A deleted bot's queued routine jobs are cancelled, its vault
    grants are dropped, and its own browser profile and desktop are wiped even
    after it switched to the shared browser. The delete answers without
    waiting for the browser and desktop releases on the sandbox VM; each
    failure is still logged with its resource kind.
  - `@groot/web`: Reset browser, on the chat panel and on the Browser page,
    deletes the local profile folder through the session manager (the local
    Chromium transport never deleted it itself). A failed wipe answers 502.

- [#191](https://github.com/AshikNesin/tiny-agents/pull/191) [`ae0099b`](https://github.com/AshikNesin/tiny-agents/commit/ae0099bfe7b438b19fd865ea839c73948afa41f9) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Delete dead code, and fail CI on new dead code. `pnpm check:dead` runs knip
  and fails on any unused file, export or unresolved import. Its message says
  to add a file loaded by path to `entry` in `knip.json`, and otherwise to run
  `scripts/codemods/remove-dead-code.ts`, which deletes unused files only with
  `--remove-files`. Oxlint's `no-unused-vars` is now an error.
  
  - `@tiny-agents/agent`, `@tiny-agents/code`, `@tiny-agents/claude-worker`:
    unused exports inside the packages lose `export` or are deleted, including
    the deprecated `createGatewayModels` alias and `ClaudeEngineError`. No
    export reachable from a package's `exports` map changes.
  - `tiny-agents`: `pnpm db:generate` runs `drizzle-kit generate` alone.
    `apps/web/drizzle/index.ts`, which only the deleted Workers entry read, and
    `scripts/db-generate.ts`, which wrote it, are gone. The script is listed in
    `additional_exclusions`, so `pnpm groot:sync` never restores it.

- [#195](https://github.com/AshikNesin/tiny-agents/pull/195) [`80eb795`](https://github.com/AshikNesin/tiny-agents/commit/80eb79545ca683eb3db84ce44f0b01716cfea5c5) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Parse durable memo and document JSON once, at the toolkit boundary. Every
  read of a task memo or task document field that holds a structured value
  (`gate:plan`, `gate:review`, `vault:use`, the questions document's questions
  and answers, the credential request) now parses it with a zod schema in
  `packages/agent/src/durable-json.ts`, and a value of the wrong shape fails at
  once with an error naming its key. Writes copy the value to JSON with
  `toJson`, which drops undefined fields.
  
  - `@tiny-agents/agent`: no public export changes. `zod` is a new dependency.
    A pending vault card in a call's details shows only when it fits the
    `ChatVaultUse` shape, fields outside that shape are dropped, and a card
    that does not fit logs a warning naming `vault`.
  - `tiny-agents`: lint rule R6 (`repo/no-double-cast`) fails any `as unknown as`
    or `as any as` in `packages/agent/src` outside test helpers, with a message
    naming `durable-json.ts`. Rule R6b (`repo/no-never-cast`) fails `as never`
    there too; the gate now carries its hooks as `GateHooks<unknown>`.
- Updated dependencies [[`ae0099b`](https://github.com/AshikNesin/tiny-agents/commit/ae0099bfe7b438b19fd865ea839c73948afa41f9), [`83ae1fd`](https://github.com/AshikNesin/tiny-agents/commit/83ae1fd3a967a9625171681c9d4059b3b3f65b47)]:
  - @tiny-agents/claude-worker@0.4.0

## 0.3.0

### Minor Changes

- [#163](https://github.com/AshikNesin/tiny-agents/pull/163) [`89350a0`](https://github.com/AshikNesin/tiny-agents/commit/89350a09bf8ecc5949e381b5a9c27eed3315ab80) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Subpath exports for `@tiny-agents/agent`. The package root is now only the
  pi-durable boundary (the runtime, the conversation and chat types, the
  toolkits and capabilities, the gateway catalog), and exports only what
  something outside the package imports: 328 named root exports become 105
  (plus `export type * from "./types"`, unchanged). The areas that never touch
  pi-durable get their own entry points, and the app imports them from there.
  No behaviour changes; this is module layout only.
  
  New subpaths:
  
  - `@tiny-agents/agent/sandbox`: `createSandboxConnection`,
    `createMemoryHostKeyStore`, and the types `SandboxConnection`,
    `SandboxConnectionOptions`, `SandboxExecOptions`, `SandboxExecResult`,
    `SandboxFile`, `PtyStream`, `PtySize`, `HostKeyStore`, `SshEndpoint`.
  - `@tiny-agents/agent/terminal`: `createTerminalService`, `parseSessionName`,
    `SessionBusyError`, `SessionLimitError`, `SessionNotFoundError`,
    `TerminalUnreachableError`, `TmuxMissingError`, and the types
    `TerminalService`, `TerminalServiceOptions`, `TerminalConnection`,
    `TerminalSessionRow`, `TerminalStatus`, `SessionName`, `PtyStream`.
  - `@tiny-agents/agent/browser`: `createBrowserSessions`,
    `closeAllBrowserSessions`, `createChromiumTransport`,
    `createRemoteCdpTransport`, and the types `BrowserSessions`,
    `BrowserSessionsOptions`, `BrowserTarget`, `BrowserTransport`,
    `ChromiumTransportOptions` (new), `RemoteCdpTransportOptions`.
  - `@tiny-agents/agent/computer`: `createComputerSessions`,
    `closeAllComputerSessions`, `createX11ComputerTransport`,
    `parseDesktopSize`, `parseExtraPackages`, and the types
    `ComputerSessions`, `ComputerSessionsOptions`, `ComputerTransport`,
    `X11ComputerTransportOptions`.
  - `@tiny-agents/agent/claude-worker`: `createSandboxClaudeWorker`,
    `claudeLoginShellLine`, and the types `ClaudeWorkerLocator`,
    `ClaudeWorkerTarget`, `ClaudeAccountStatus`, `ClaudeWorkerMode`,
    `SandboxWorkerOptions`.
  
  `createSandboxToolkit`, `createBrowserToolkit` and `createComputerToolkit`
  need pi-durable and stay on the root. `./testing` and `./peer-envelope` are
  unchanged; the server now imports `stripPeerEnvelope` from `./peer-envelope`
  like the client does.
  
  **Breaking** (`@tiny-agents/agent`): every name above is no longer exported
  from the root; import it from its subpath. `parsePeerEnvelope`,
  `stripPeerEnvelope` and `PeerEnvelope` are only on `./peer-envelope`.
  
  Removed from the package's public surface (nothing outside the package
  imported them; they stay exported from their source modules inside it):
  
  - Runtime and store: `ConversationNotFoundError`, `ModelNotFoundError`,
    `AgentRuntimeOptions`, `TurnOutcome`, `StoreLockedError`,
    `acquireStoreLock`, `StoreLock`.
  - Capabilities and policy: `defaultPermission`, `effectivePermission`,
    `CapabilityInfo`, `CapabilityKind`, `CapabilitySelection`, `ToolInfo`,
    `applyPermissions`, `compilePolicy`, `PermissionsDoc`, `resolveModelId`,
    `CompiledPolicy`, `Permissions`.
  - Approvals, the Tool gate and the engine seam: `approvalOf`,
    `recordDecision`, `ApprovalDecision`, `ApprovalState`, `ApprovalView`,
    `GateHooks`, `GatePlan`, `ToolGate`, `GateCall`, `GateStore`,
    `ToolGateOptions`, `GateUserMessage`, `refuseUnattended`, `AgentEngine`,
    `CompiledConversation`, `EngineSubmission`, `ClaudeEngineFallback`,
    `CLAUDE_CODE_MODEL_PREFIX`, `CLAUDE_PLAN_NOTE`, `claudeCodeBareModel`,
    `claudeCodeFallback`, `engineKindForConfig`, `engineKindForModel`.
  - Projection and transcript: `ChatProjection`, `unansweredOf`,
    `FoldOutcome`, `ProjectionSnapshot`, `deriveChat`, `diffChat`,
    `chatState`, `CHAT_USER_ENTRY`, `peerOf`, `attachmentsOf`, `queuedOf`,
    `RawChat`.
  - Classifier and reviewer: `classifierFromModels`,
    `DEFAULT_CLASSIFIER_MODEL`, `Classifier`, `REVIEW_QUESTIONS`,
    `REVIEW_THRESHOLDS`, `ReviewEvent`, `ReviewInput`, `ReviewVerdict`.
  - Vault, redaction and credentials: `GrantsDoc`, `VAULT_RULE`, `vaultGrant`,
    `VaultRefusal`, `REDACTED`, `SecretRedactor`,
    `CREDENTIAL_REQUEST_TTL_MS`, `credentialResultDetails`, `credentialsOf`,
    `pendingCredentialDetails`, `SECRET_FIELD_TYPES`, `CredentialFieldType`,
    `CredentialRequestOutcome`, `describeItem`, `VAULT_APPROVAL_TTL_MS`,
    `VaultToolkitOptions`, `OriginMismatchError`, `SecretFill`.
  - Toolkits: `ASK_OWNER`, `questionsOf`, `createTasksExtension`,
    `TaskStatus`, `TaskPriority`, `CodeChangedFile`, `CodeHarnessRecord`,
    `CodeModelRecord`, `CodeThreadStatus`, `CodeToolkitOptions`,
    `TodayOptions`, `SandboxToolkitOptions`, `AttachmentsToolkitOptions`,
    `createRoutinesExtension`, `confirmationCard`, `MAX_BLOCKED_REASON`,
    `RoutineCreateInput`, `VISION_SYSTEM`, `DEFAULT_QUESTION`, `Transcriber`,
    `CUSTODY_RULE`, `SkillContent`, `SkillSummary`, `isPrivateAddress`,
    `WebToolkitOptions`, `UnauthorizedError`.
  - Browser and computer internals: `conversationBrowserTarget`,
    `isBlockedPrivateUrl`, `normalizeCredentialRequest`, `BrowserClock`,
    `BrowserDriver`, `BrowserOpenState`, `BrowserPhase`, `BrowserSession`,
    `BrowserToolkitOptions`, `BrowserVnc`, `LiveBrowserSession`,
    `LiveBrowserTab`, `DesktopGoneError`, `normalizeKeys`, `OWNER_DRIVING`,
    `OwnerDrivingError`, `SHARED_COMPUTER_PROFILE`, `WindowMismatchError`,
    `windowTarget`, `ComputerApp`, `ComputerDesktop`, `ComputerDriver`,
    `ComputerOpenState`, `ComputerPhase`, `ComputerToolkitOptions`,
    `ComputerWindow`, `LiveComputer`, `OpenDesktopOptions`, `WindowBinding`.
  - SSH, terminal and Claude worker internals: `SANDBOX_IDLE_TIMEOUT_MS`,
    `describeSandboxError`, `hostKeyHash`, `verifyHostKey`,
    `DEFAULT_SSH_PORT`, `DEFAULT_SSH_USER`, `ForwardRefusedError`,
    `HostKeyChangedError`, `PreDispatchError`, `SandboxTimeoutError`,
    `TMUX_INSTALL_COMMAND`, `TerminalExecResult`, `MAX_SESSIONS`,
    `SCROLLBACK`, `SESSION_PREFIX`, `TERM`, `TMUX_SOCKET`, `noWorkerLocator`,
    `CLAUDE_WORKER_NODE_VERSION`, `CLAUDE_WORKER_PACKAGES`,
    `CLAUDE_WORKER_STACK_VERSION`.
  - Models: `CLAUDE_OAUTH_TOKEN_MARKER`, `ClaudeOauthTokenError`,
    `GATEWAY_ENV_KEYS`, `aiProviderIds`, `assertNoClaudeOauthToken`,
    `builtinProviderIds`, `configuredProviderIds`, `createGatewayModels`,
    `createProviderModels`, `findClaudeOauthToken`, `isGatewayConfigured`,
    `primaryProviderId`, `providerSetupHint`, `ProviderStatus`.
  - pi-durable image re-exports: `ImageLimits`.
  
  The package's own tests that used the root for internals
  (`policy`, `projection`, `runtime` and `attachments` tests) import them from
  their source modules, as the rest of `tests/server/app/agent` already does.
  
  `checkPublicUrl` and `isPrivateAddress` move to `toolkits/public-url.ts`, so
  no subpath loads pi-durable (`/browser` and `/claude-worker` reached it
  through the web toolkit).

- [#150](https://github.com/AshikNesin/tiny-agents/pull/150) [`e14a12f`](https://github.com/AshikNesin/tiny-agents/commit/e14a12f917572c757f115e31402748e080bad20c) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Claude plan: set `CLAUDE_CODE_ENGINE_ENABLED=1`, sign in once, and use it.
  The app now installs and runs the Claude Code worker on the sandbox itself
  (the VM or the local container) over the same SSH endpoint as the browser and
  terminal: Node when needed, the pinned Agent SDK and Claude Code, the bundled
  worker (`dist/server/claude-worker.mjs`), started on the sandbox's loopback and
  reached through an SSH tunnel — no `tailscale serve`, token or unit file.
  Settings → Claude plan shows the setup and login state and opens a terminal tab
  running `claude auth login` to sign in (`POST /terminal/sessions` takes
  `run: "claude-login"`, the Terminal page takes `?tab=`). The local sandbox image
  preinstalls Claude Code. **Breaking:** the hand-run worker is gone —
  `CLAUDE_WORKER_URL`/`CLAUDE_WORKER_TOKEN`, the macOS/Linux worker guides and the
  systemd/launchd files are removed; the sandbox is the only path. The worker now
  starts without a login (each session checks it), and the launcher unsets
  API-key and backend overrides. See ADR 0010.

- [#163](https://github.com/AshikNesin/tiny-agents/pull/163) [`ff9c364`](https://github.com/AshikNesin/tiny-agents/commit/ff9c3643377ed3a0bc379f0b8690a6cd846f9ab7) Thanks [@AshikNesin](https://github.com/AshikNesin)! - One Worker connection for both Claude worker clients. `@tiny-agents/claude-worker/client`
  exports `connectWorker(resolveTarget, options)`, which owns the heartbeat and
  silence close, reconnecting with backoff (finding the worker again on every
  attempt), the handshake, worker restart detection by the `welcome` boot id, a
  resume cursor per session, requests and their replies (sent again on the next
  socket while unanswered), the queue while disconnected, and the wording of a
  refused token or an HTTP status. The Claude plan bot engine and the Claude Code
  harness are thin protocol layers on it.
  
  The worker's socket envelope is shared: `welcome` carries `bootId`, every
  request is answered with `reply` (was `coding.reply`), and the bot protocol's
  `resume` takes a `requestId` and answers where the session is before it
  replays.
  
  The Claude plan engine gains what only the harness had: it finds the worker
  again on every reconnect instead of caching its first address, and a worker
  restart ends the turn it was running with a visible error ("The Claude worker
  restarted…") instead of leaving the chat busy forever. A turn still waiting to
  be sent goes to the new worker. Its tool calls stay idempotent, and replaying
  an old turn never runs its tools again (bot sessions join at the worker's
  latest event).
  
  The worker labels `.avif` assets `image/avif`, matching the Code page.

- [#159](https://github.com/AshikNesin/tiny-agents/pull/159) [`1fc7691`](https://github.com/AshikNesin/tiny-agents/commit/1fc769128276b1c25b1e78f751d33de68fa10904) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Code page harness adapters (issue [#157](https://github.com/AshikNesin/tiny-agents/issues/157), ADR 0011, ADR 0012): the Code page
  drives any coding agent through one adapter contract, starting with Shelley
  and Claude Code.
  
  `@tiny-agents/code` (new) holds the contract — `HarnessInstance`,
  `TranscriptItem` rows upserted by id, thread and instance events, honest
  `Capabilities`, `HarnessHost` — the drivers (`drivers/shelley`: Shelley's
  stream2, snapshot list, normalizer and usage report moved off the client;
  `drivers/claude-code`: Claude Code on the sandbox through the worker's coding
  mode), and a test kit (`capabilityProblems`, an in-memory thread index).
  
  `@groot/web` replaces the Shelley-only server code with a harness-generic
  layer: `code_threads` (followed/unread, and the index for harnesses without
  their own list) and `code_handoffs` (migration 0006, old Shelley rows copied
  at boot), one hub over every instance, a watcher that delivers hand-off
  finishes and pushes for any harness, and `/api/v1/code/*` routes
  (`/api/v1/shelley/*` is removed). The Code page renders the contract: a
  merged list with a harness filter, a harness picker for new threads, and
  controls that follow each harness's capabilities (approval and question
  cards, permission modes, steer/queue, recovery, Changes, usage).
  
  `@tiny-agents/agent` replaces the `shelley` toolkit with `code`:
  `code_start`/`code_send`/`code_status`/`code_list`/`code_models` (Shelley by
  default, any harness by name), keeping `shelley_start` and `shelley_send` as
  aliases; `ChatToolCall.shelley` becomes `ChatToolCall.code` (older results
  still parse).
  
  `@tiny-agents/claude-worker` adds the coding mode: Claude Code's built-in
  tools in a plain working directory, `acceptEdits` by default, approvals and
  questions through `canUseTool`, steer/queue/interrupt, history, fork and a
  fixed set of workspace operations, with its own concurrency budget.

- [#176](https://github.com/AshikNesin/tiny-agents/pull/176) [`bb9fec6`](https://github.com/AshikNesin/tiny-agents/commit/bb9fec6089651c66d975c919884be5690d0d4833) Thanks [@AshikNesin](https://github.com/AshikNesin)! - One Model catalog owns model ids. `AgentRuntime.catalog` (`ModelCatalog`) lists
  the picker's models, says which ids a bot can run on (`has`), resolves an id to
  its registry model (`resolve`, `model`), gives one model's entry (`info`) and
  the providers' status (`providers`, `canAnswer`). It replaces
  `listModels()`, `hasModel()`, `providerStatus()` and `hasConfiguredProvider()`
  on the runtime, and `resolveModelId` in the policy module. The `custom:` and
  `claude-code/` grammar now lives only in `parseModelId`/`formatModelId`; the
  vision transcriber and Side-calls use it instead of their own parsers.
  
  A Claude plan bot's Side-calls (memory capture) run on the same model when a
  registry provider serves it, instead of always being skipped. Whether a bot's
  model sees images no longer depends on the picker's allowlist.

- [#163](https://github.com/AshikNesin/tiny-agents/pull/163) [`5563dcd`](https://github.com/AshikNesin/tiny-agents/commit/5563dcd9d3f3fde3f338d0150a426dba854866de) Thanks [@AshikNesin](https://github.com/AshikNesin)! - One sandbox connection. Everything that reaches the sandbox VM (or the local
  sandbox container) now goes through one `SandboxConnection`
  (`createSandboxConnection(endpoint)`), built once in the app's composition
  root (`sandboxConnection()` in `sandbox-host.ts`) and handed to the sandbox
  toolkit, attachments, the terminal, the computer, the browser and the Claude
  worker. Its interface is `exec(cmd, { stdin, timeoutMs, maxBytes,
  settleOnExit })`, `pty(cmd, size)`, `readFile`, `writeFile`, `forward(port)`
  and `close()`. Behind it: one channel pool with a lazy shared dial, the
  defaults, TOFU host keys (unchanged), the pre-dispatch-only retry rule, the
  idle close (5 minutes), a closed forward retiring its connection (tailscaled
  stalls later channels on it), and one "Cannot reach the sandbox" wording.
  Attachments, the Claude worker, the computer's tool calls and the browser's
  setup and tunnels no longer pay a fresh SSH handshake per call or per socket.
  
  **Breaking** (`@tiny-agents/agent`): the toolkits and transports take
  `{ connection }` instead of host, port, user, host keys and key; the removed
  exports are `createSsh2Transport`, `SandboxTransport`, `SandboxSession`,
  `createSsh2TerminalTransport`, `Ssh2TerminalTransport(Options)`,
  `TerminalTransport` (now `TerminalConnection`) and `dialSsh`;
  `createSandboxClaudeWorker` takes `connection` instead of `endpoint` and
  `dial`.

- [#147](https://github.com/AshikNesin/tiny-agents/pull/147) [`f83139d`](https://github.com/AshikNesin/tiny-agents/commit/f83139da1ddcf6e9861b71ffab229c9e7fc5e757) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Share bots with guests (issue [#145](https://github.com/AshikNesin/tiny-agents/issues/145)): a collaborative chat where the owner and a
  guest write in the same conversation with a bot.
  
  `@groot/web` adds guests (Settings → People: name, email and a password the
  owner passes on) and per-bot sharing (bot settings → Sharing). A shared bot's
  chat is one conversation everybody in it sees live; each message shows its
  sender, and the bot reads it as `Name: message` with a prompt line naming
  everyone and asking it to reply `[skip]` when people only talk to each other
  (those replies are hidden and leave the Bot list alone). Guests reach only the
  bots shared with them (chat, approvals, Questions, live browser and computer
  views), uploads, Code and their own account; every other route answers 403
  (`guest.guard.ts`, default-deny). In a shared chat every vault use asks and
  only the owner may approve it, and memory capture and injection are off. New
  tables `guests` and `bot_guests` (migration 0005). Nothing changes until a
  guest is added: an account with no `guests` row is the owner.
  
  `@tiny-agents/agent` adds `ChatMessage.author` / `QueuedMessage.author` (the
  trusted sender, stored on the entry by `submit({ author })`, with the name
  prefix stripped from the transcript text), `authoredText`, `SKIP_REPLY` and
  `isSkipReply`.

- [#144](https://github.com/AshikNesin/tiny-agents/pull/144) [`07ef32e`](https://github.com/AshikNesin/tiny-agents/commit/07ef32ec5092a30c17e8668c1931b04867c705c2) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Add the Code page: a first-class workspace for the Shelley coding agent (issue [#143](https://github.com/AshikNesin/tiny-agents/issues/143)).
  
  `@groot/web` talks to Shelley's official HTTP/SSE API from the server only
  (`SHELLEY_URL`, the only setting; requests carry `X-Exedev-Userid` for an
  exe.dev Shelley's require-header guard): one
  `/api/stream2` connection (`ShelleyHub`) feeds the live conversation list,
  per-conversation streams, unread markers, Pushover pushes (`shelley.update`)
  and bot hand-off finishes. `/api/v1/shelley/*` is a curated allowlist of
  Shelley routes (lists, conversation, steer/queue/stop/retry/resume/fork,
  settings, background jobs, `@` file search, skills, uploads, git diffs,
  files and images). `/code` shows every conversation and subagent, a live
  transcript with per-tool rows (live bash output, patch diffs, subagent
  links, screenshots), the composer (steer, queue, `@` files, `/` commands,
  attachments, skills), model and reasoning switching, a context meter, cost,
  and a Changes panel with line comments. New tables `shelley_handoffs` and
  `shelley_seen` (migration 0004).
  
  `@tiny-agents/agent` adds the `shelley` toolkit (`shelley_start`,
  `shelley_send`, `shelley_status`, `shelley_list`, `shelley_models`; no tools
  without a store; start and send default to Allow via the new
  `ToolInfo.allowByDefault`)
  and `ChatToolCall.shelley`, the hand-off card a `shelley_start` result
  carries.

- [#152](https://github.com/AshikNesin/tiny-agents/pull/152) [`56c0bd5`](https://github.com/AshikNesin/tiny-agents/commit/56c0bd51e1de477542d21c2361c047686e32b6e1) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Terminal: copy/paste that works and a steadier screen. Ctrl+V (and
  Ctrl+Shift+V, Shift+Insert, Cmd+V) now pastes from the browser, bracketed,
  even on plain-http pages; xterm used to turn Ctrl+V into ^V. Dragging over
  text in tmux copies it to the browser clipboard (tmux `set-clipboard on`
  plus an OSC 52 handler that accepts tmux's empty selection and refuses
  clipboard reads from the VM), with a "Copied" toast; Shift/Option+drag
  selects locally and Ctrl+C / Ctrl+Shift+C / Cmd+C copies it. Right-click
  opens a Copy / Paste / Select all menu, and the keys panel's paste is a
  real (bracketed) paste. Glitch fixes: unicode11 widths so emoji/CJK line up
  with tmux, truecolor through tmux, tabs attach at the rendered size (no
  120x34-then-resize redraw), a second browser tab or device no longer kicks
  the first off (no `attach -d`), the grid no longer widens its own column,
  hidden tabs never shrink the pty, and the terminal resets before a
  re-attach redraws. Pings run while the page is visible (no idle reconnect
  while reading; half-open sockets are detected) and the server pauses on
  client back-pressure. New: font size controls (A-/A+, Ctrl/Cmd +/-/0), a
  cols×rows badge while resizing, tuned light/dark ANSI palettes, Cmd/Ctrl+
  click links, and Reconnect after a detach.

- [#177](https://github.com/AshikNesin/tiny-agents/pull/177) [`18498d5`](https://github.com/AshikNesin/tiny-agents/commit/18498d57e533d3db6bbd812fa62cade3e18ad74a) Thanks [@AshikNesin](https://github.com/AshikNesin)! - One tool-call row for both engines. A tool call's chat row (its status,
  output, timing, approval and every Owner wait card) now comes from one
  projection, `tool-call-row.ts`, that the pi transcript and the Claude plan
  engine both use. On the Claude plan, a call waiting on a Question, a
  credential request or a takeover now shows that card instead of a bare
  "running" row, and a finished call shows its sources, Code hand-off,
  answers, credentials, takeover and clipped output as on pi. pi rows are
  unchanged.

- [#163](https://github.com/AshikNesin/tiny-agents/pull/163) [`c4759b1`](https://github.com/AshikNesin/tiny-agents/commit/c4759b13157722cac114bb5d24eb2f560dc880a1) Thanks [@AshikNesin](https://github.com/AshikNesin)! - One Tool gate for both bot engines (ADR 0014). A Claude plan tool call now
  goes through the same gate as a pi one: it is counted while it waits for your
  approval (the Bot list badge, push notifications), its result is scrubbed of
  vault values, auto-review can approve it, and vault cards and refusals from
  gate plans apply. YOLO mode reads one document for both engines, so a vault
  tool called without a vault item runs under YOLO on the Claude plan too, and a
  denied call shows as denied. Inside the package, `AgentEngine` is now a real
  per-conversation interface: `PiEngine` owns the pi-specific code and
  `AgentRuntime` only picks the engine (including the gateway fallback latch),
  holds the store and merges activity.

- [#177](https://github.com/AshikNesin/tiny-agents/pull/177) [`4ee6a86`](https://github.com/AshikNesin/tiny-agents/commit/4ee6a864e003e31faeb1a6848388f423456b7570) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Every vault sink goes through one use sequence.
  
  - `run_command` with `secrets` plans, asks, records and resolves through the
    shared vault sequence instead of calling the broker by hand:
    `vaultGatePlan` now takes several uses (`IntendedUses`: the uses, an
    `everyUse` flag, an optional sink rule checked after policy, extra card
    fields), and
    `useAllFromSink` resolves them nested, the way `useFromSink` (now its
    one-item form) does for one. The approval card is built by the shared plan:
    a single secret's card shows the item's real kind (and username for a
    login) instead of a fixed `api_key`; several secrets join their handles and
    labels as before; a long command is cut at 2000 characters on every card. A
    denied or expired command records against the uses the call was planned
    for.
  - New `VaultTargetMovedError` (root export, carries `actual` and the audit
    `reason`): `OriginMismatchError` and `WindowMismatchError` extend it.
    `useFromSink` turns one thrown by a sink into a `refused_origin`
    `VaultError` worded by the sink. The app checks `instanceof` instead of the
    error's name, so a desktop window that moved before typing is now audited as
    `refused_origin` ("active window changed before typing") instead of
    `sink_error`.
  - `resolveConnectionSecret` (MCP connection headers) runs the same internal
    path as `useItem`: one policy, audit, resolve and last-used step for both.
    The connection still receives the value, its audit rows and messages are
    unchanged.

- [#153](https://github.com/AshikNesin/tiny-agents/pull/153) [`501ed71`](https://github.com/AshikNesin/tiny-agents/commit/501ed71b7d370bf76c625f42a25eb6b7a3521705) Thanks [@AshikNesin](https://github.com/AshikNesin)! - YOLO mode (issue [#151](https://github.com/AshikNesin/tiny-agents/issues/151)): a per-chat switch in the chat header under which
  every tool call that would ask the owner runs without a card, including
  `askOnly` tools and cards already waiting when it is switched on. Vault uses
  always keep their card, and turns another bot or a guest started still ask.
  It lives in the conversation's new `tiny.yolo` document (`YoloDoc`), so a New
  chat starts with it off. The agent runtime adds `yolo(ref)` and
  `setYolo(ref, on, by)`; the gate records such calls as `approval: "yolo"`;
  `ToolInfo` gains a `vault` flag the Claude plan engine uses to keep vault
  sinks asking. The app adds `PUT /bots/:id/yolo` (owner only) and a `yolo`
  event on the bot's chat stream.

### Patch Changes

- [#162](https://github.com/AshikNesin/tiny-agents/pull/162) [`2cb4ea8`](https://github.com/AshikNesin/tiny-agents/commit/2cb4ea8e9fd925ccac5e662dc7ed203b1ca71727) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Auto-review: the classifier now defaults to `typesafe/jev` and calls Workers
  AI's `/accounts/{account}/ai/run` through the AI Gateway (`cf-aig-gateway-id`,
  with `CLOUDFLARE_API_KEY` as `Authorization`). Through the gateway, the old
  default `@cf/cloudflare/clef` bills against Unified Billing credits and, on the
  gateway's `workers-ai` route, so did Jev: without credits every review failed
  with 402 and the owner got every approval card. A failed review now logs a
  warning with its error.

- [#155](https://github.com/AshikNesin/tiny-agents/pull/155) [`756aa4b`](https://github.com/AshikNesin/tiny-agents/commit/756aa4b7d0ed378ed248b6d306c385b2e97e38d0) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Keep a Claude Code chat's history across a server restart. The runtime synced the conversation before the engine had read `agent.db.claude.json`, so the empty in-memory session shadowed the saved transcript (and the next save overwrote the file). The engine now merges the saved transcript and resume id into an already-synced session, reads the file before it ever writes it, and loads it before serving a chat watcher.
- Updated dependencies [[`e14a12f`](https://github.com/AshikNesin/tiny-agents/commit/e14a12f917572c757f115e31402748e080bad20c), [`ff9c364`](https://github.com/AshikNesin/tiny-agents/commit/ff9c3643377ed3a0bc379f0b8690a6cd846f9ab7), [`1fc7691`](https://github.com/AshikNesin/tiny-agents/commit/1fc769128276b1c25b1e78f751d33de68fa10904), [`721a473`](https://github.com/AshikNesin/tiny-agents/commit/721a473961c44b6a08d4360a192bede1d169d0c6)]:
  - @tiny-agents/claude-worker@0.3.0

## 0.2.0

### Minor Changes

- [#116](https://github.com/AshikNesin/tiny-agents/pull/116) [`7bb89a5`](https://github.com/AshikNesin/tiny-agents/commit/7bb89a5e0074c587192067032a45edf64cd140e0) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Bots can run on any pi-ai provider, not only the Cloudflare AI Gateway.
  `AI_PROVIDERS` lists provider ids in order (default `cloudflare-ai-gateway`),
  e.g. `openai` to call OpenAI directly with `OPENAI_API_KEY`, or
  `cloudflare-ai-gateway,openai` for both. The first provider's models keep bare
  ids; the others' read `custom:<provider>/<model>`. `createProviderModels`
  replaces `createGatewayModels` (kept as an alias), and the runtime gains
  `providerStatus()` and `hasConfiguredProvider()`, which the models endpoint
  returns as `providers` with a setup hint per provider. Once any provider has
  credentials, unconfigured providers' models are no longer listed. Model
  infos carry the serving provider's name.

- [`998668e`](https://github.com/AshikNesin/tiny-agents/commit/998668e8f9612c282ce193f838bf826eab50c602) Thanks [@claude](https://github.com/claude)! - Bots can ask the owner clarifying questions mid-reply (human in the loop).
  The new `ask_owner` tool (runtime-installed `questions` capability, read-only)
  takes 1–4 questions with optional options and multiple choice, and waits
  durably — the approval gate's wait, now shared as `waitForOwner`/`WaitTracker`
  in `waiting.ts` — until `AgentRuntime.answerQuestions` records the answers or
  a dismissal; `dismissQuestions` and `pendingQuestions` cover the rest, and
  `ActivityChange.questions` counts waiting calls. Transcript tool calls gain
  the `awaiting_answer` status and `questions`/`answers`. App side: every bot
  gets the toolkit, `POST /bots/:id/questions/:taskId` answers or dismisses,
  an owner message dismisses waiting questions so it is read right after, the
  bot list carries a `questions` count for the sidebar badge, and the chat
  renders the questions with the shadcn Questionnaire. Faux mode asks sample
  questions on "/ask".

- [#66](https://github.com/AshikNesin/tiny-agents/pull/66) [`4285c60`](https://github.com/AshikNesin/tiny-agents/commit/4285c608210820ec2720debb143cac1b9caa09f1) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Add auto-review (issue [#65](https://github.com/AshikNesin/tiny-agents/issues/65)): a per-bot switch that lets a classifier approve
  low-risk "Ask" tool calls the owner clearly asked for, so they run without an
  approval card. The reviewer can only remove a card, never deny: a call it does
  not approve, a classifier error or a timeout shows the card as before. Vault
  uses and askOnly tools always ask, and so do turns another bot started. The
  classifier reads the bot's instructions, the owner's latest messages and the
  pending call, never tool results.
  
  The agent package gains `Classifier` / `createClassifier` (Workers AI
  classifiers through pi-ai: Clef by default, any other via `CLASSIFIER_MODEL`,
  e.g. `typesafe/jev`), `createReviewer`, the `reviewer` runtime option and
  `CapabilitySelection.autoReview`. Gated results of auto-approved calls carry
  `approval: "auto"`, and chat tool calls show it. The schema adds
  `Bot.autoReview` (default off). New env var: `CLASSIFIER_MODEL`. See
  docs/features/auto-review.md.

- [#50](https://github.com/AshikNesin/tiny-agents/pull/50) [`28cc58f`](https://github.com/AshikNesin/tiny-agents/commit/28cc58f724801d5afa28b275e7cd5ca4d4a919c1) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Deepen bot delivery and reply reading (architecture review):
  
  - Every message put in front of a bot (owner sends, mentions, relayed
    replies, bot-to-bot `message_bot`, routine fires) now goes through one
    module, `bots.conversation.ts`, which reconciles the durable conversation
    with the bot row before submitting. `message_bot` previously skipped the
    reconcile, and a routine whose bot model was removed retried forever
    instead of pausing, because the reconcile ran outside its error handling.
  - `AgentRuntime.finishedReplies(ref)` returns a conversation's finished
    assistant replies (none while busy), with `error` set on a model failure.
    The bot-to-bot relay and the routine completion watcher both use it. The
    watcher previously looked for a "⚠" prefix that chat messages never carry,
    so a routine run whose reply failed stayed "awaiting".
  - Owner sends that write a `chat.user` entry (attachments, peer deliveries)
    record their request id, exposed as `ChatMessage.requestId`. The chat
    store uses it to confirm optimistic echoes, so a send with a file no longer
    leaves a duplicate pending bubble next to the server-annotated message.
  - The sidebar approvals badge updates while a bot is still replying.
  - The real and faux runtime boots share their post-open wiring.

- [`1d8cb7a`](https://github.com/AshikNesin/tiny-agents/commit/1d8cb7acd10802cf1d430eb38829f844c7e5c2cd) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Bot-to-bot messaging toolkit (issue [#12](https://github.com/AshikNesin/tiny-agents/issues/12)): the new `createBotsToolkit(store)` adds a `message_bot(to, text)` tool plus a roster prompt section listing the other bots. The app injects a `BotMessagingStore` that owns delivery; the tool derives `sourceKey` and `requestId` from the durable tool task (the `tasks` idempotency key), so pi-durable replays deliver exactly once.

- [`7147d40`](https://github.com/AshikNesin/tiny-agents/commit/7147d406ca552b24cea73277b38c93170b715aa9) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Bot-to-bot communication (issue [#12](https://github.com/AshikNesin/tiny-agents/issues/12)): tag a bot with @ in any composer and
  it receives an attributed copy of the message; its reply relays back into
  the host chat as "Reply from <name>". A new "bots" toolkit gives agents a
  message_bot(to, text) tool with the same relay back to the sender,
  loop-guarded (8 sends per pair per 10 minutes). Delivery is a BotMessage
  ledger (pending, delivered, answered) keyed by requestId and sourceKey so
  pi-durable tool replays and retried sends never duplicate a message.

- [`554fe18`](https://github.com/AshikNesin/tiny-agents/commit/554fe18aeeb803ec970a2e0f9065d6dd39f80e8a) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A browser session manager and one SSH connection module.
  
  - `createBrowserSessions(options)` owns which browsers are live: lazy open,
    shared launches, the driver flag (action tools now wait on the owner's
    hand-back instead of polling), the idle sweep on an injectable clock, and
    `peek`, which never launches a browser. Closing a browser that is still
    opening cancels the open, so a reset or wipe can no longer come back as a
    browser that finished opening after it. The app creates one manager
    (`browser.sessions.ts`) and hands it to the toolkit (`sessions` option)
    and its routes; the module-level `startBrowserSession`, `setDriver`,
    `closeBrowserSession`, `closeBrowserTab`, `getLiveBrowserSession`,
    `browserOpenState`, `browserProfilesDir`, `liveBrowserProfiles`,
    `fillSecretInBrowser`, `browserTabOrigin` and `resetBrowserSessionsForTests`
    exports are gone (`closeAllBrowserSessions` stays and closes every
    manager). The vault sinks and the credential request sheet moved to
    `browser-vault.ts`; `browser-guard.ts` holds the ref and URL rules so the
    transports no longer import the toolkit. Gate plans no longer start a
    browser to plan a fill.
  - `ssh/connection.ts` is the one dial for the sandbox toolkit, the terminal
    and the browser's CDP tunnel: TOFU host-key pinning against one
    `HostKeyStore` (the CDP tunnel now pins too), an `error` listener that
    outlives the handshake (ssh2's second error after a timeout no longer
    crashes the server), the channel pool and `PreDispatchError`. The sandbox
    toolkit closes a pooled session that failed instead of dropping it with
    its keepalive running, and the terminal rebinds when the sandbox endpoint
    changes. The app reads one `sandboxEndpoint()` (host, port, user and one
    kv-backed key store under `SANDBOX`) for every SSH user; the terminal's
    separate `TERMINAL` pins are no longer written.

- [#25](https://github.com/AshikNesin/tiny-agents/pull/25) [`5bc76f2`](https://github.com/AshikNesin/tiny-agents/commit/5bc76f2e8a00227cc331067a8b4ed825fb1af8bf) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Browser as a first-class bot capability (issue [#24](https://github.com/AshikNesin/tiny-agents/issues/24)): a `browser` toolkit
  with seven gated tools (`browser_navigate`, `browser_snapshot`,
  `browser_click`, `browser_type`, `browser_press_key`, `browser_scroll`,
  `browser_screenshot`) driving one Chromium persistent context per bot
  profile (in-process Playwright, no debug port). The web app gains
  `/bots/:id/browser` routes: an MJPEG live view over a plain streaming
  response (JWT-cookie `<img>`, no WebSocket), a POST input channel that
  injects mouse/key events through the same CDP session the agent uses, a
  driver flag for takeover (action tools wait while the human drives; a
  masked secret field sends keystrokes straight into the page so values
  never enter model context, logs, or the transcript), and a profile-reset
  endpoint. Client: BrowserPanel docked beside the chat with live view,
  driver badge, take-control/release, and the masked field. `@groot/core`:
  the compression filter now also skips `multipart/x-mixed-replace` so the
  MJPEG stream is never buffered.

- [`16cfe00`](https://github.com/AshikNesin/tiny-agents/commit/16cfe00b63d9d8ffb29efc4e058d0290dc6e2b40) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Browser: full-control live view. With SANDBOX_HOST set, each bot's Chrome now
  runs headful on a private VNC display on the VM (installed automatically on
  first use) and the browser panel streams it with noVNC: real Chrome UI, mouse
  and keyboard, tabs, clipboard sync, full screen, a draggable panel width and a
  Retina-sharp canvas that fits its box. Taking control and releasing it keep
  the agent on whichever tab the owner left in front. VNC and CDP stay on
  127.0.0.1 on the VM; the WebSocket is guarded by one-time tickets. Deploys
  without SANDBOX_HOST get a headless browser for the bot and a panel that says
  there is no live view. Removed: the JPEG screencast and its `GET /browser/live`
  and `POST /browser/input` routes. New: `BROWSER_SCALE`,
  `POST /browser/start|vnc-ticket|resize`.

- [`514b6ef`](https://github.com/AshikNesin/tiny-agents/commit/514b6efda40bb2268920402a0f7260e06b6ba3da) Thanks [@AshikNesin](https://github.com/AshikNesin)! - First-class capabilities per bot (issue [#1](https://github.com/AshikNesin/tiny-agents/issues/1)): approvals, skills, toolkits and remote MCP.
  
  - **Capabilities:** `AgentRuntime.open` gains `capabilities` — a toolkit, the bot's skills or an MCP connection, each a pi-durable extension behind the approval gate, selected per conversation by `configure({ capabilities })`. `Allow · Ask · Off` per tool (`BotAgentConfig.capabilities`), with read-only tools defaulting to allow. `installCapability`/`uninstallCapability` hot-swap connections; `listCapabilities` describes them for the UI.
  - **Approvals:** an `ask` tool waits on a task-scoped approval document (`api.watchDoc`) and re-attaches after a restart; `decideApproval`/`pendingApprovals` answer and count them; the side effect of an unsafe tool never runs twice across a crash (memo-guarded). Chat events carry `ActivityChange.approvals`.
  - **Tool UI data:** `ChatMessage.toolCalls` now carry id, args, status (running/awaiting*approval/done/error/denied/interrupted/aborted), output, duration, sources (web tools) — built from `pi.tool-result` entries and live `tool_execution*\*` events.
  - **Toolkits:** `tasks` (moved to `toolkits/tasks`), `web` (Cloudflare Web Search API + Browser Rendering `/markdown`, SSRF-guarded, `CLOUDFLARE_API_BASE_URL` front door supported) and `time`.
  - **Skills:** the `skills` capability lists a bot's skills in a stable prompt section and serves `load_skill`/`read_skill_file`; `save_skill` is ask-only. `SKILL_NAME` validates Agent Skills naming.
  - **MCP:** `connectMcp` (Streamable HTTP with SSE fallback, `list_changed`, OAuth via `OAuthClientProvider`) and `createMcpCapability` (`mcp:<slug>`, tools `mcp__<slug>__<tool>`, replay from annotations). Depends on `@modelcontextprotocol/sdk` 1.29.0.
  
  App side (not a published package): Bot gains `toolkits`/`toolPermissions` (existing bots keep `tasks` via migration), Skill/BotSkill and Connection/BotConnection tables, `/api/v1/capabilities`, `/skills`, `/connections` (test, reconnect, authorize, OAuth callback, client metadata document), `POST /bots/:id/approvals/:taskId` with `alwaysAllow`, `SECRETS_KEY` (AES-256-GCM at-rest secrets) and a ConnectionManager that connects at boot without blocking readiness.

- [#110](https://github.com/AshikNesin/tiny-agents/pull/110) [`9a2224e`](https://github.com/AshikNesin/tiny-agents/commit/9a2224ecf1bd5a26aa2502365abdfae8ae725794) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Auto-review's classifier runs through the Cloudflare AI Gateway only, so every
  review shows up in the gateway's logs. It calls the gateway's `workers-ai`
  route with the same settings as chat models (`CLOUDFLARE_API_KEY` as
  `cf-aig-authorization`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_GATEWAY_ID`);
  without them auto-review stays off. Classifier ids read
  `cloudflare-ai-gateway/<model>`.

- [#117](https://github.com/AshikNesin/tiny-agents/pull/117) [`4814aca`](https://github.com/AshikNesin/tiny-agents/commit/4814aca75211052126f2dfdd163f16ebbb6d50f0) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Experimental Claude Pro/Max inference. Bots can select `claude-code/<model>`
  ("uses your Claude plan"). Turns go to a loopback worker that drives the
  official Claude Agent SDK. tiny-agents does not read, store, or refresh the
  Claude login, does not set `ANTHROPIC_BASE_URL`, and refuses to boot when
  model-provider config contains an `sk-ant-oat` token. `CLAUDE_CODE_ENGINE_ENABLED`
  is the kill switch. Default fallback is pause.

- [#111](https://github.com/AshikNesin/tiny-agents/pull/111) [`ceb61ee`](https://github.com/AshikNesin/tiny-agents/commit/ceb61eee088193ec8f487b2f6fecbd729d8a236b) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Computer (issue [#108](https://github.com/AshikNesin/tiny-agents/issues/108)): every bot gets a desktop. With SANDBOX_HOST set, the
  first `computer_*` call (or "Open computer") installs XFCE, xdotool, scrot,
  xclip and wmctrl on the sandbox VM and starts an XFCE desktop per browser
  profile on its own Xtigervnc display, at a fixed size (`COMPUTER_DESKTOP_SIZE`,
  default 1280x800). The new `computer` toolkit sees with screenshots and acts
  with clicks, keys, typing, drags and scrolls in the same pixels (Anthropic's
  computer-use vocabulary): `computer_screenshot`, `computer_zoom`,
  `computer_click`, `computer_type`, `computer_key`, `computer_open_app`,
  windows, clipboard, `computer_wait`, `computer_request_takeover` and the vault
  sink `computer_fill_secret`. Every action answers with a fresh screenshot;
  effects ask first, and closing a window, closing shortcuts (alt+F4, ctrl+q,
  ctrl+w) and clipboard reads always ask. Typed text, clipboard text and vault
  values travel over stdin, never argv, and are never echoed. While the owner
  drives, actions wait and screenshots are refused. A bot can ask the owner to
  take over: the chat shows an "Action needed" card, the owner is notified, and
  the bot resumes from a screenshot once they hand back. A desktop left by a
  crash is reattached; one that died is relaunched on the next call.
  
  The chat gains a Computer panel (noVNC, scaled, never resized; take control,
  paste, full screen, reset) beside the Browser panel, routes
  `GET /bots/:id/computer`, `POST /bots/:id/computer/start|vnc-ticket|driver`
  and `DELETE /bots/:id/computer/profile`, and a `/bots/:id/computer/vnc`
  WebSocket; the browser's VNC bridge is now shared (`desktop.vnc.ts`). New
  chat tool status `awaiting_takeover`, vault target kind `window` (every use
  asks), and logins list `computer_fill_secret` by default. New optional env:
  `COMPUTER_DESKTOP_SIZE`, `COMPUTER_IDLE_MINUTES`, `COMPUTER_EXTRA_PACKAGES`.
  Without SANDBOX_HOST nothing changes: no tools offered, no panel toggle.

- [#49](https://github.com/AshikNesin/tiny-agents/pull/49) [`5c3262f`](https://github.com/AshikNesin/tiny-agents/commit/5c3262fc24846a01c669e93af9fe9cdeceddd680) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Every bot has every built-in toolkit (ADR 0004). The per-bot toolkit
  switches and the `toolkits` column are gone; a bot is shaped by its tool
  permissions alone (Off removes a tool), and effectful tools still ask first.
  Automatic capabilities (vision, tool search, today's date) are marked
  `auto` and hidden from the bot's settings, which also drops the Memory and
  Vision switches that did nothing. The `time` toolkit is replaced by
  `createTodayCapability`, a prompt line with today's date in the owner's
  timezone. Routines accept a relative `{ kind: "in", minutes }` schedule
  resolved by the tool, and their tool text is shorter. An unconfigured web
  toolkit offers the model no tools.

- [`2e60f7b`](https://github.com/AshikNesin/tiny-agents/commit/2e60f7ba3404b8bff5985ccf3a9828d7393c53c5) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Finished replies are matched to what they answer by request id, not by
  timestamps. `finishedReplyTo(state, requestId)` returns a submission's turn
  outcome (`answered` with the turn's last message, every refused tool and the
  newest blocked reason; `pending`; or `unknown`), so a mid-turn "Let me
  check…" never stands in for the answer and two queued submissions never swap
  replies. Every user message now records its submit request id on its entry
  (not only sends with attachments or peer attribution), so clients confirm an
  Echo by id. `lastMessage` and the diagnostics grouping read those entries as
  user messages too.

- [#115](https://github.com/AshikNesin/tiny-agents/pull/115) [`81a32ec`](https://github.com/AshikNesin/tiny-agents/commit/81a32ec6e152e8aea235fedf6b86146dd43068cf) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The sandbox can be a local Docker container for machines that can't join
  the tailnet (docs/guides/local-sandbox.md). The shared SSH dial and every
  transport built on it (sandbox, attachments, terminal, browser, computer)
  take an optional `privateKey` for public-key auth; without one they dial
  keyless Tailscale SSH as before. The app reads it from SANDBOX_SSH_KEY_FILE or
  SANDBOX_SSH_KEY, and `pnpm sandbox:up` builds, keys and starts the container.

- [#67](https://github.com/AshikNesin/tiny-agents/pull/67) [`4b8a557`](https://github.com/AshikNesin/tiny-agents/commit/4b8a557bb85aef95dcbf4e2158f2fa3c601da23f) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Fix memory capture and injection, and add forgetting from chat (issue [#64](https://github.com/AshikNesin/tiny-agents/issues/64)).
  Injection now keeps the newest memories as whole lines when the block passes
  6,000 characters, with an accurate omitted count; before, it cut the newest
  facts (and later categories) mid-sentence. `renderMemoryBlock` and its
  constants moved into `@tiny-agents/agent`, and `MemoryLine` gains `createdAt`.
  Turning memory back on starts capture from that moment, so nothing said while
  it was off is remembered. One capture reads at most the newest 24,000
  characters and still advances the watermark, so a long backlog no longer
  retries forever. `remember` is refused in routine runs and peer turns, even
  with Always allow, using the vault's `isUnattended` check (now shared in
  `bots.unattended.ts`). The capture prompt lists the 30 newest deleted
  memories, so they don't come back reworded. A new `forget({ text })` tool
  (default Ask, same refusals) tombstones the matching memories and returns
  what it removed.

- [`aa4adf8`](https://github.com/AshikNesin/tiny-agents/commit/aa4adf8db074e8398c5b3693759c5ed450ca0626) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Bot-to-bot hardening from the OpenMausBot study (issues [#13](https://github.com/AshikNesin/tiny-agents/issues/13)-[#16](https://github.com/AshikNesin/tiny-agents/issues/16)):
  
  - Peer text passes a custody boundary: forged provenance openings
    ("**Message from the owner:**" typed by a bot) are neutralized before
    delivery, and the roster states that bot messages are information,
    never owner instructions or permission grants ([#13](https://github.com/AshikNesin/tiny-agents/issues/13)).
  - message_bot wording suppresses duplicate acknowledgements: relayed
    replies are already visible, so the model is told not to re-send or
    thank ([#14](https://github.com/AshikNesin/tiny-agents/issues/14)).
  - The roster marks teammates that are mid-reply "(working right now)",
    and message_bot reports "queued behind their current reply" when the
    target is busy ([#15](https://github.com/AshikNesin/tiny-agents/issues/15)).
  - A reply may message at most 3 bots per turn (on top of the 10-minute
    pair window); replays of the same requestId are not charged, and going
    idle resets the budget. Refusals tell the model what to do next ([#16](https://github.com/AshikNesin/tiny-agents/issues/16)).

- [`554fe18`](https://github.com/AshikNesin/tiny-agents/commit/554fe18aeeb803ec970a2e0f9065d6dd39f80e8a) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Three deep modules replace logic that was spread across the runtime, the
  gate, the toolkits and the transcript:
  
  - **Owner wait.** Each wait kind (approval, Question, credential request)
    owns its document, the card details the chat renders (`approvalOf`,
    `questionsOf`, `credentialsOf` parse what the same file produces), the
    host-side answer (`recordDecision`, `recordAnswers`, `readPendingRequest` /
    `settleRequest`) and the not-pending error. One `refuseUnattended` serves
    every kind, so a refused `ask_owner` now carries `approval: "refused"` and
    a Routine run sees it as blocked. `decideApproval` refuses a call that
    never asked: the wait marks its document `asked`, and a decision for a
    running call without that mark throws `ApprovalNotPendingError` instead
    of approving it. `GateHooks.replaySafe(args)` lets a tool declare a call
    replay-safe for some arguments (one that only waits on the owner), so a
    restart re-attaches instead of reporting "interrupted".
  - **Chat projection** (`ChatProjection`). The fold from pi-durable events to
    chat states, the window and the diff moved out of `watchChat` into a pure
    module tests drive with recorded events. Unanswered reasons are recovered
    from the conversation's submission records on every snapshot, so a
    reconnect and a one-shot `readChat` show them. `readChat` of an idle
    conversation reads the store directly without opening a watch.
  - **Policy** (`compilePolicy`, `applyPermissions`, `resolveModelId`,
    `PermissionsDoc`). A pure function from catalog, selection and installed
    extensions to the agent change and the permissions document. `familyOf`
    reads the `custom:` tag the runtime actually emits.

- [#21](https://github.com/AshikNesin/tiny-agents/pull/21) [`85971f0`](https://github.com/AshikNesin/tiny-agents/commit/85971f05a93f87dc801a9a71237729c9e49d3a61) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Grok-style bot-to-bot transcript UI: add `@tiny-agents/agent/peer-envelope`
  with `parsePeerEnvelope` / `stripPeerEnvelope`, a shared parser for the
  system attribution prefixes the delivery pipeline writes ("Reply from X:",
  "Message from X (bot):", "[From the owner, in Y's chat]"). The web client
  now renders cross-bot traffic as attributed cards — peer avatar + name
  header for relays and message_bot deliveries, a "You · in {host}'s chat"
  label for mentions, and an avatar handoff pill for the message_bot tool row
  — instead of raw prefixed bubbles, and bot-list previews show the payload
  rather than the prefix. The stored text and everything the model reads is
  unchanged.

- [#60](https://github.com/AshikNesin/tiny-agents/pull/60) [`371f766`](https://github.com/AshikNesin/tiny-agents/commit/371f766487b4800ad9c228326012f471822ebf94) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Push notifications via Pushover (issue [#57](https://github.com/AshikNesin/tiny-agents/issues/57)). `@groot/core/notification` replaces the `send-push-notification` wrapper with a small fetch client (`pushover.ts`) behind a channel port (`notifier.ts`) and a `NotificationService` whose `notify()` never blocks or throws: per-event switches, dedupe backed by the new `NotificationLog` table (so replays after a restart stay quiet), coalescing with cancel-on-resolve, quiet hours with a digest, throttling (30/h, 5/min per bot) with one "suppressed" summary, retries for transient failures only, and the 429/invalid-credentials channel states. Free text is scrubbed (`scrub.ts`: links, registered redactors, secret-looking runs, length caps). Settings live in the `notifications` app setting; `/api/v1/notifications` serves status, settings, a test send, re-validation and the log, and Settings gains a Notifications tab (`@groot/shell`). The agent's `WaitTracker` reports each waiting call (`onTransition`, with the tool and a preview) and `AgentRuntime.onWait` exposes it. App side: approvals, questions (plus one reminder), failed and long replies while the chat is closed, and routine results, misses and pauses push with deep links (`/chats/:botId?focus=approval:<task>` scrolls to the card); the startup ping becomes a silent `system.started`. Vault approvals name the item and target host, credential requests push to `/vault/requests/:task` and expire with the request, the vault's reveal/delete/refused-fill alerts become the locked `vault.alert` security event, and the vault's secret redactor scrubs every push (`WaitInfo` gains `subject` and `expiresAt`).

- [#61](https://github.com/AshikNesin/tiny-agents/pull/61) [`1592b0d`](https://github.com/AshikNesin/tiny-agents/commit/1592b0de69f7afdc8bb2937c4d97746d5dd6509d) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Bots read uploaded files, not just images (issue [#58](https://github.com/AshikNesin/tiny-agents/issues/58)).
  
  - Every upload is sniffed: the stored MIME is the bytes' type, a mismatch or an executable is a 415, and code and plain-text extensions are allowed.
  - Files extract in a worker thread (memory cap, timeout) to `chat/<id>/extract.json`:
    - text and code, CSV/TSV, JSON/YAML (validity), HTML as text;
    - PDF pages, outline and metadata (unpdf);
    - DOCX/ODT as Markdown, XLSX/ODS sheets (cached formula values, hidden sheets), PPTX/ODP slides with notes;
    - zip/tar/tgz/gz listings with traversal, ratio and size caps, never extracted.
  - `Upload` gains `sha256`, `extractStatus`, `extractError`, `extractMeta` and `extractedAt`.
  - Sends carry a reference line per file with its id and state, plus the file's text when it is small, fenced as `<attachment … untrusted>`.
  - New `attachments` toolkit, given to every bot: `list_attachments`, `read_attachment`, `search_attachment` and `copy_attachment_to_sandbox` (binary SFTP writes: `SandboxSession.writeFile` takes bytes). Ids are scoped to the conversation.
  - New routes `GET /uploads/:id` and `GET /uploads/:id/text`; content responses send `nosniff`; deleting an upload removes its extraction.
  - File chips show the extraction state and open a text-only preview. The owner's bubble and memory capture leave file text out (`stripAttachmentNotes`).
  - The vision send path keeps file notes alongside the images.

- [#68](https://github.com/AshikNesin/tiny-agents/pull/68) [`3834e7b`](https://github.com/AshikNesin/tiny-agents/commit/3834e7b5566ea04dffa7f3e15f045306829a97c4) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Routines run in conversations of their own and show results as cards in the bot's chat (issue [#63](https://github.com/AshikNesin/tiny-agents/issues/63)).
  
  - `Routine.conversationId` (nullable unique, both engines, migration `routine_conversation`): created on a routine's first fire from the bot's config and reconciled on every fire (`submitToBot` takes an optional routine target). A fire never adds input to the bot's chat or the owner's queued messages, and runs of one routine share their conversation so later runs see earlier ones.
  - A finished run shows as a card in the bot's chat, rendered from its `RoutineRun` row and merged into the timeline by finish time. The chat stream sends `routine-runs` on connect and `routine-run` as runs finish. Cards are not transcript entries, so the bot's context is unchanged. A failed submit no longer writes a "paused" notice into the chat; the run's card says so.
  - The watcher correlates replies inside the routine's conversation only, so the owner chatting during a run never becomes its output.
  - `CapabilitySelection.unattended` (agent): a conversation nobody watches refuses `ask` tool calls instead of waiting (`approval: "refused"` on the tool call, `FinishedReply.refused`), never auto-reviews, and `ask_owner` / `request_credentials` return at once. The watcher fails such a run with the tool named, e.g. "Needs approval for `send_email`; set it to Allow for this bot to use it in routines."
  - "Is this a routine turn?" is now `Routine.conversationId = ?` (`conversationOwner` / `isRoutineConversation` in `bots.owner.ts`), used by the recursion guard, the vault, memory, notifications, skills, browser, credential requests and bot-to-bot messaging. The `**Routine "` text checks are gone. The owner can manage routines while a run is working.
  - A routine run's `message_bot` gets no answer relayed back, since that would land in the bot's chat. Moving a routine to another bot starts a fresh conversation for it; deleting a routine or its bot stops its conversation.

- [`db1c8aa`](https://github.com/AshikNesin/tiny-agents/commit/db1c8aa284e424ba3c92068466a87f0439af7fa2) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Routines (issue [#18](https://github.com/AshikNesin/tiny-agents/issues/18)): schedule any bot to run a prompt on a once/cron/interval schedule in IST.
  
  Engine (phase A): Routine/RoutineRun tables (both engines, unique (routineId, scheduledFor) as the exactly-once ledger), a pure schedule module (next occurrence via cron-parser in Asia/Kolkata, grace clamp, cronstrue sentences, IST wall-clock labels), a fast LLM-free `routine-fire` job that submits the labeled prompt into the bot's durable conversation with a stable requestId and chains the next delayed job, an activity-feed completion watcher that resolves awaiting runs with a reply preview plus a boot sweep for restarts, and a JWT-protected REST API under /api/v1/routines (CRUD, pause/resume, run now, run history).
  
  UI (phase B): a Routines page with upcoming runs, schedule cards (enable toggle, run now, edit, delete), and recent executions with status chips, durations, and manual/schedule trigger badges. The editor dialog picks a bot and compiles Once / Daily / Weekly / Interval / Custom cron presets into the schedule union (once carries an explicit +05:30 IST offset), showing the plain-English sentence and the next 3 fire times in IST before saving.
  
  Chat toolkit (phase C): a `routines` toolkit on the agent package, per-bot enable like tasks/web, so the owner can set up a routine in chat. `create_routine(name, prompt, schedule)` validates the union exactly like the API and answers with a confirmation card (the cronstrue sentence plus the next 3 fire times in IST); `list_routines` shows each routine's sentence, next run, and paused marker; `update_routine` and `delete_routine` are partial and replay-safe (durable memo delete report); `run_routine_now` fires a manual occurrence. `list_routines` defaults to allow, the mutating tools to ask. Routine.sourceKey (nullable unique, both engines, same pattern as Task.sourceKey) makes creates exactly-once across pi-durable replays, and the app-side store adapter rejects routine management from routine-fired turns (the recursion guard) while list stays open.
  
  Also fixes a latent bug in the pg-boss queue adapter: `delaySeconds` was silently dropped (pg-boss v12 has no such option), so every delayed Postgres job ran immediately; it now maps onto `startAfter`.

- [#20](https://github.com/AshikNesin/tiny-agents/pull/20) [`c1572ce`](https://github.com/AshikNesin/tiny-agents/commit/c1572cec3d397bf650cf5407fa8be8d2d689c828) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Sandbox toolkit (issue [#19](https://github.com/AshikNesin/tiny-agents/issues/19)): a keyless shell on the shared sandbox VM over
  Tailscale SSH. Three gated tools — run_command (exec with timeout and
  detached mode), read_file (binary-safe SFTP; non-UTF-8 described, not corrupted)
  and write_file (UTF-8 content, written to a temp name then renamed). One pooled ssh2 connection per process, no credentials
  (the tailnet ACL is the authentication), TOFU host-key pinning persisted in
  KV. Wired as a built-in capability behind SANDBOX_HOST / SANDBOX_PORT /
  SANDBOX_USER; read_file defaults to allow, run_command and write_file ask.

- [#132](https://github.com/AshikNesin/tiny-agents/pull/132) [`e7cd039`](https://github.com/AshikNesin/tiny-agents/commit/e7cd039d60bc9b9f26939931d691a2958ed308df) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Adds self-improvement: a `self-improve` capability whose `update_instructions` tool lets a bot propose edits to its own system prompt, taking effect from its next message. The tool is `askOnly` — the owner approves every change in chat, with the proposed text on the approval card — and the store adapter refuses writes outside the owner's own turns (routine runs, peer deliveries), the same rule as `remember`. The bot's current instructions render as a prompt section beside the tool. Every applied change (self or manual editor edit) appends a full-snapshot `prompt_revisions` row before the bot row updates, giving append-only, revertable history — the database analog of an instructions file under git.

- [#49](https://github.com/AshikNesin/tiny-agents/pull/49) [`786e799`](https://github.com/AshikNesin/tiny-agents/commit/786e799d53e2a6e58f053fb49d6c228e260eb27c) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Bots share one browser profile by default. The browser toolkit now keys live
  browsers by profile (`BrowserTarget`: profile plus tab): bots on one profile
  share one Chrome, and so its logins, each driving a tab of its own, with the
  acting bot's tab brought to the front. A bot can be switched to its own
  profile in the bot dialog (new `browserProfile` column, `"shared"` or `"own"`).
  Taking control and Reset act on the whole shared browser; the panel warns
  before a reset signs every bot out. Existing per-conversation profiles are no
  longer used, so sites need one fresh sign-in on the shared profile.

- [`92c2060`](https://github.com/AshikNesin/tiny-agents/commit/92c2060bfbdfa1969764ae80372f899251e08a52) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Add task tools: a pi-durable "tasks" extension (create/list/update/complete/delete_task) that lets bots manage the app's task list from chat, replay-safe with callId-keyed exactly-once creates. AgentRuntime.open gains an `extensions` option; testing.ts gains `respondWith` (faux tool-call replies) and re-exports `fauxToolCall`.
  
  Also: container-env tolerance for the gateway URL builders. Coolify and
  docker-compose editors keep literal quotes around values
  ('"https://…"', '"[{…}]"'); those now unquote instead of producing
  "Invalid URL" at send time, GATEWAY_BASE_URL validates as a URL (falls
  back to the real gateway host with a boot warning), a bad custom-provider
  prefix is skipped with a warning instead of crashing mid-chat, and
  GATEWAY_CUSTOM_PROVIDERS/GATEWAY_MODEL_ALLOWLIST tolerate quote wrapping.
  createGatewayModels(env) accepts an explicit env; AgentRuntime passes its
  snapshot.

- [`9f88d8f`](https://github.com/AshikNesin/tiny-agents/commit/9f88d8f5837bcffa1440bb57511d1e4c9b9f0690) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Terminal capability (issue [#28](https://github.com/AshikNesin/tiny-agents/issues/28)): a `/terminal` page with xterm.js tabs
  attached to tmux sessions on the sandbox VM, reached over the same keyless
  Tailscale SSH as the sandbox toolkit. Sessions live in tmux on the VM (own
  socket, `ta-terminal`), so tabs survive browser closes, network roams,
  redeploys and device switches. Server: stateless TerminalService + fresh
  ssh2 connection per attached tab (tailscaled stalls multiplexed channels),
  single-use ticket WS bridge (binary pty frames, resize control frames,
  1000 permanent / 4000 idle / 1011 attach-fail close semantics). Client:
  lazy xterm chunk with WebGL-to-DOM fallback, reconnect with fresh tickets,
  close-confirm on running processes.

- [`4c9ad9c`](https://github.com/AshikNesin/tiny-agents/commit/4c9ad9c7166a4b204c15843064f6513e1e985f38) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Terminal keys panel + full screen: `/terminal` gains a Termius-style
  collapsible keys column (esc/tab/arrows/home/end/pgup/pgdn, ^C ^D ^Z ^L ^R,
  sticky ctrl/alt, symbols | \ ~ -, clipboard paste) that writes pty bytes
  into the active tab. Below `md` the panel overlays the terminal as a
  translucent `w-28` column (phones start collapsed, remembered in
  localStorage); at `md+` it docks beside the terminal as a `w-44` column.
  Full-screen support (header toggle, `terminal-region` fixed inset-0 with
  CSS as the source of truth and the Fullscreen API best-effort, Escape
  keyboard lock where supported) and an `onControls` registry so the page can
  drive any mounted view without re-rendering on socket lifecycles.

- [#52](https://github.com/AshikNesin/tiny-agents/pull/52) [`1aba64a`](https://github.com/AshikNesin/tiny-agents/commit/1aba64adc300564792ce34e7a65d067d02ee9148) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Web search and page fetch go through TinyFish instead of Cloudflare. `web_search` calls `https://api.search.tinyfish.ai` and `web_fetch` calls `https://api.fetch.tinyfish.ai` (markdown, live fetch, `ttl: 0`). Both need `TINYFISH_API_KEY`; the calls themselves are on TinyFish's free tier. `CLOUDFLARE_API_BASE_URL` is no longer read.

- [`a6a4e79`](https://github.com/AshikNesin/tiny-agents/commit/a6a4e79fded85cb2fa1e7bbd2c3560555ea07ea7) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A vault use names its target's kind. `VaultUse.targetKind` (`origin`, `host`,
  `command`, `connection`) says how the item's policy reads `target`, so the
  vault no longer branches on tool names and a new sink declares its kind
  instead of editing policy. Sinks share one sequence, `useFromSink` (grant,
  gate decision, moved-target refusal, broker use), instead of each repeating
  it. A sink that throws is audited `sink_error` (new `VaultOutcome`) and does
  not bump the item's last use; before, it was audited `used`. A connection's
  secret resolves through the same policy check as every other use. The vault
  raises owner alerts through `vault.alerts.ts` rather than importing the
  notification wiring. Credential requests record the bot on their audit rows,
  refuse a second submit while one is filling, and settle as filled even when
  saving the login to the vault fails afterwards.
  
  Alongside: `conversationOwner` returns the bot behind a conversation (id,
  name, model, browser profile, memory flag) and whether it is the bot's chat
  or a routine's, so no caller re-joins the bot row; `chatOwner` names the
  chat case. Push notifications for a failed or long reply and memory
  capture's debounce are steps of the settled pipeline (`bots.settled.ts`),
  which now records when each reply started; nothing else listens for idle.
  A Turn that settles while a memory capture is running re-arms the quiet
  window instead of being dropped.

- [#59](https://github.com/AshikNesin/tiny-agents/pull/59) [`9029da7`](https://github.com/AshikNesin/tiny-agents/commit/9029da718a59d989f03a27e9a581d81244cf6698) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Add the vault (issue [#56](https://github.com/AshikNesin/tiny-agents/issues/56)): bots use the owner's logins, cards, one-time codes and API keys by handle, and the model never sees a value. The agent package gains the `VaultBroker` port and `SecretValue`, a process-wide `secretRedactor` that scrubs every gated tool result and the transcript view, gate plans for tools (`withGatePlan`: refuse, ask regardless of permission, add to the card, offer a "for this chat" grant kept in the new `tiny.grants` document, expire the approval), expiring owner waits, the `vault` toolkit (`vault_list`), `browser_fill_secret`, `browser_enter_code` and `request_credentials` in the browser toolkit (with an in-page origin check and a login/payment form classifier), `http_request` in the web toolkit, and `secrets: [{handle, env}]` on `run_command`: values over stdin into env vars for one command, every use approved, the command confined in a locked-down systemd unit to its items' hosts. `SANDBOX_EGRESS_ALLOWLIST` confines every sandbox command to an outbound allowlist. `AgentRuntime.decideApproval` takes `{ grant }`, and `credentialRequest` / `settleCredentialRequest` answer credential requests; new chat tool statuses are `awaiting_credentials` and `expired`. Core's logger and Sentry run every message through a scrubber the app can register (`setScrubber`). The schema adds `VaultItem`, `VaultAuditEvent` and `Connection.secretRef`. The app ships 1Password Connect and local backends, the Vault page with step-up, credential request sheets, and vault approval cards; see docs/features/vault.md.

### Patch Changes

- [`6eb3213`](https://github.com/AshikNesin/tiny-agents/commit/6eb3213531c944636c0810c0d900a8e7ba3aa0a5) Thanks [@claude](https://github.com/claude)! - `AgentRuntime.readChat(ref)` reads a conversation's chat state once (the snapshot `watchChat` delivers first) for one-shot readers such as the relay, the routines watcher and memory capture, replacing the watch-then-stop idiom at those call sites. The bot-to-bot relay now runs for the conversation that went idle instead of sweeping every bot with pending deliveries on each idle; the boot sweep is unchanged.

- [`31d338d`](https://github.com/AshikNesin/tiny-agents/commit/31d338d3c702dbf51129b07fd3267d85f17909a4) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Every bot submit path (sendMessage, mention delivery, bot-to-bot relay) now reconciles the durable conversation's configuration from the bot row before submitting, and a saved `vision` toolkit is dropped when the model sees images natively. Previously a conversation kept the config from its last explicit configure, so a model that gained vision (e.g. glm-5.3-flash) left the stale see_image prompt installed and the bot fabricated attachment ids.

- [#98](https://github.com/AshikNesin/tiny-agents/pull/98) [`666cafd`](https://github.com/AshikNesin/tiny-agents/commit/666cafd7c4ddcd692fd31aa1ef5dd847b842f348) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Approval cards now say what the bot wants to do in plain words: "Chief wants to
  open a page", "wants to delete a task", "wants to run a routine now", instead of
  "wants to opened a page" built from the past-tense label the transcript shows
  afterwards. Every built-in tool carries an imperative `askLabel` next to its
  `label` in the capabilities API, and tools without one (connection tools) read
  "wants to use <tool name>". The Always allow button's tooltip uses the same
  wording.

- [`58ad432`](https://github.com/AshikNesin/tiny-agents/commit/58ad4328986aa69ed7281425ceae42ba254e3d46) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Bot-to-bot relay fix: each delivered message is now answered by the
  assistant reply that actually follows it, not the target's latest reply.
  A restart sweep can no longer relay a stale pre-delivery reply, and two
  messages queued to the same bot each get their own answer relayed back
  (one reply could previously answer both, losing the second). Hand-typed
  mentions also match case-insensitively ("@ada" reaches "Ada") and the
  composer placeholder hints at "@ to tag a bot".

- [`e55fe6f`](https://github.com/AshikNesin/tiny-agents/commit/e55fe6f4fbe58704569e5ae5bfce36561e737275) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Browser toolkit: resolve a system chromium on deploy images. The executable
  chain now also picks up Debian's apt chromium (`/usr/bin/chromium`, installed
  via `railpack.json` `aptPackages`) after the VM's headless shell and before
  Playwright's bundled binary, so production deploys get a working browser with
  no env vars. The "no browser installed" error now names all three fixes.

- [`8af6c00`](https://github.com/AshikNesin/tiny-agents/commit/8af6c000505b5cc575993db964318ae25f439086) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Browser live view: serve frames over SSE instead of MJPEG. multipart/
  x-mixed-replace in an <img> does not survive reverse proxies — Cloudflare
  (in front of the production deploy) buffers or reshapes it and the panel
  stays black even though the browser session is healthy. The live route now
  emits `event: frame` SSE messages (base64 JPEG) — the same transport the
  chat feed already streams through — and BrowserPanel paints each frame
  into the viewport <img> as a blob URL. Verified end-to-end against the
  sandbox VM chromium: first frame ~56ms after connect.

- [`98b28d2`](https://github.com/AshikNesin/tiny-agents/commit/98b28d291238d236f4d693f72759bfcd34680637) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Browser panel: full screen now fills the screen, and the panel has a new look.
  The bot's connection to Chrome on the VM used to drop silently after about a
  minute of idle (the local CDP forwarder was an HTTP server, and its 60 s header
  timeout cut the WebSocket). Resizing then did nothing while the session still
  looked open, so a window expanded after a pause stayed at its old size in one
  corner of the canvas. The forwarder is now a plain TCP relay, a browser that
  dies is dropped (the panel shows Closed instead of a frozen view, and the
  bot's next browser tool call opens a fresh one), and `POST /browser/resize`
  answers 502 when it cannot resize instead of 200 with nothing done. The viewer
  sends one resize at a time, refits to the latest panel size afterwards, and
  retries a failed fit twice. Fitting the Chrome window now takes one round trip
  to the VM instead of four, so the window keeps up with the screen when you
  enter or leave full screen, and a panel narrower than Chrome's 500 px minimum
  window (the 360 px panel, a phone) shows the whole window scaled down instead
  of cropped. The panel is now a card with a title, a live status line (Live,
  Connecting, Reconnecting, Headless, Closed) with who is driving and the URL,
  labelled Paste and Full screen buttons, Take control and Release control in
  the header, a header that collapses to icons when narrow, and empty, starting
  and failed states that match the rest of the app.

- [#26](https://github.com/AshikNesin/tiny-agents/pull/26) [`d241660`](https://github.com/AshikNesin/tiny-agents/commit/d241660baa5767d9df7a88c8cbe5b80aa0613061) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Browser toolkit: with SANDBOX_HOST set, bot browsers run on the sandbox VM —
  each session launches a per-profile headless-shell there (CDP on 127.0.0.1,
  tunneled through the same keyless Tailscale SSH channel as the sandbox
  toolkit) and playwright-core connects over CDP. Closing a session kills the
  remote chromium. Deploys without SANDBOX_HOST still fall back to the local
  chain (apt chromium / bundled Chromium).

- [#53](https://github.com/AshikNesin/tiny-agents/pull/53) [`493336a`](https://github.com/AshikNesin/tiny-agents/commit/493336a4d360cfdb3da04c09cbdb43bef62f9523) Thanks [@AshikNesin](https://github.com/AshikNesin)! - `browser_snapshot` reads Playwright's accessibility snapshot, and click and type act on those refs. `browser_type` replaces a field in one step. A text field is clicked first so the text lands in the page on the VM's Chrome; date, color, range and select fields are filled directly. It used to send one key event per character, which timed out on the VM link and could land in the address bar.

- [#115](https://github.com/AshikNesin/tiny-agents/pull/115) [`a8a008d`](https://github.com/AshikNesin/tiny-agents/commit/a8a008d51e84d0df42eb513cb7b492669e37fca2) Thanks [@AshikNesin](https://github.com/AshikNesin)! - browser_type on a dropdown now chooses the option whose label or value is
  the text. It called Playwright's `fill`, which throws on a <select>, so bots
  could not pick an option; the unit test's stub accepted `fill` on a select
  and hid it.

- [`b0e6a13`](https://github.com/AshikNesin/tiny-agents/commit/b0e6a13731c221245673146d37a547c71fb191ed) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Browser on a VM: starting a second bot's browser no longer hangs while another
  bot's browser is open. The launch lock was inherited by Xtigervnc, vncconfig
  and Chrome, so it stayed held for as long as the first browser ran and every
  other launch waited on it until it timed out with "VM exec timed out: start the
  browser". The browser processes now release the lock, a launch waits for it at
  most 25 s with a clear error, the launch script always ends by itself before
  the app gives up on it (so timed-out scripts no longer pile up on the VM and
  start browsers nobody can reach), and a launch that fails midway tears down
  what it started. The lock file is now `~/.tiny-agents/browser-launch.lock`.

- [#98](https://github.com/AshikNesin/tiny-agents/pull/98) [`a3c31c7`](https://github.com/AshikNesin/tiny-agents/commit/a3c31c790262a4747d64e9b3bdbfd4d7e15eb4b1) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Long chats open fast and stay fast. Opening a chat, reconnecting, or catching
  up after a slow connection used to send and render the whole conversation,
  which grows forever (one conversation per bot). The live stream now starts
  with the newest 60 messages; scrolling up loads earlier messages 50 at a time
  (`GET /api/v1/bots/:id/messages?before=…`) without moving what is on screen,
  and a reconnect keeps the history already loaded.

- [#55](https://github.com/AshikNesin/tiny-agents/pull/55) [`601772a`](https://github.com/AshikNesin/tiny-agents/commit/601772a74aff3dc4542b763f9faf43e62835479f) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Turn individual MCP connection tools on or off for every bot, and open any tool on its own page. Each row in a connection's tool list now has a switch and links to `/connections/:id/tools/:tool`, which shows the tool's description, behavior hints (read-only, idempotent, destructive, open world), input and output schema (as fields or raw JSON Schema), an "Available to bots" switch, and a playground that calls the tool on the live server from a generated form or a JSON editor. Tools that may change data ask before running. Turned-off tools are kept in the new `Connection.disabledTools` column, are never installed into the runtime (so no bot sees them, whatever its own permissions say), and stay off across reconnects; tools a server adds later start on. New endpoints: `GET`/`PATCH /connections/:id/tools/:tool` and `POST /connections/:id/tools/:tool/call`. The agent package's cached MCP tool info now carries `outputSchema` and the destructive/open-world hints, and call results carry `structuredContent`.

- [#98](https://github.com/AshikNesin/tiny-agents/pull/98) [`2cb97ff`](https://github.com/AshikNesin/tiny-agents/commit/2cb97fffd97ace0cd763e6c3984289dc0d2420aa) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Deleting a bot now closes its browser tab. In the shared browser its tab
  closes (or, if it was the browser's first tab, goes blank and is freed) and the
  other bots' tabs stay as they are; a browser that no bot uses any more closes.
  A bot with a browser of its own has that browser closed and its profile
  (cookies and logins) wiped. Before, the tab stayed open next to other bots'
  tabs until the whole shared browser went idle.

- [#51](https://github.com/AshikNesin/tiny-agents/pull/51) [`f1e3914`](https://github.com/AshikNesin/tiny-agents/commit/f1e39146a6cd72b104b41a905080fea52a9a340c) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Bump dependencies, including `@earendil-works/pi-durable`, `pi-ai`, and `chord` to 1.4.0. Document definitions pass `checkpointWhen: () => false` so ordinary changes stay deltas. Sentry 11, files-sdk 3, and SimpleWebAuthn 14 needed small call-site updates.

- [`2ab32b4`](https://github.com/AshikNesin/tiny-agents/commit/2ab32b4820df9871a27f9312b8f29c3bad5f8e3d) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Durability follow-ups: `delete_task` remembers (via durable tool memos) that an attempt started and how it ended, so a rerun after a crash reports the delete instead of "No task with id"; chat snapshots load the whole transcript in 500-entry pages instead of only the newest 1000 entries; a failed `AgentRuntime.open` now closes the Harness/storage it opened before releasing the store lock.

- [`2ab32b4`](https://github.com/AshikNesin/tiny-agents/commit/2ab32b4820df9871a27f9312b8f29c3bad5f8e3d) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Key `create_task`'s exactly-once create on the durable tool task (salted with the conversation's persisted `pi.provider` UUID) instead of the provider's tool call id. Call ids come from the upstream model and are only unique within one assistant message: OpenAI-compatible providers may reuse short ids or send none, which made a later create silently return an earlier task (or skip dedup entirely for empty ids). Adds restart tests that close the runtime mid-reply and mid-tool-call and verify the work resumes exactly once.

- [`9e6b629`](https://github.com/AshikNesin/tiny-agents/commit/9e6b629b9146186b3d3b08cc65f3a78c32943389) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Allow AgentRuntime.open to take an env snapshot (options.env). The faux/E2E boot uses it to clear GATEWAY_MODEL_ALLOWLIST, which otherwise filters the faux test model out of /models and breaks e2e bot creation on machines whose .env sets the allowlist.

- [`8dd01ad`](https://github.com/AshikNesin/tiny-agents/commit/8dd01ad7f48d3326a124eb838f0b9061797f31c7) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Fix memory capture discarding short preferences: use a 24-byte owner-text threshold, the bot's own model instead of a hardcoded gateway model, assistant context, and today's date. Preserve the watermark and log returned model errors. Exclude peer/routine exchanges from capture.
  
  Add an approval-gated `remember` tool for immediate chat-side saves. Saves share background capture's transaction, dedupe (including deleted memories), and budget without advancing its watermark. Existing read-only memory adapters remain compatible.

- [#104](https://github.com/AshikNesin/tiny-agents/pull/104) [`0826ecb`](https://github.com/AshikNesin/tiny-agents/commit/0826ecbc3ea7c3e68fa93bb00648688d53cb0b81) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Move to groot 3.0: Hono instead of Express, Drizzle on SQLite instead of
  Prisma, a table-backed job queue instead of honker, code config instead of
  config.yml and varlock. tiny-agents stays on Node (Chromium, ssh2 and the
  pi-durable store run in-process).
  
  - **Your data moves over on the first boot.** A database from the Prisma
    build is renamed to `app.db.prisma-backup-<time>` and every row is copied
    into the new layout: users, passkeys, bots, past chats, skills, connections,
    messages, tasks, vault items and audit events, uploads, routines and runs,
    memories, the notification log, and key-value settings (local vault
    secrets, SSH host keys, app and notification settings). Routines re-arm
    their next run on boot.
  - **Existing passwords keep working.** A bcrypt hash from the old build is
    accepted once and replaced with a PBKDF2 hash on that sign-in. Vault
    step-up accepts both.
  - **Uploads persist across redeploys.** They now live beside the database
    (`/app/data/uploads` with the current volume) instead of `./local/uploads`
    in the container; files still in the old folder are copied over.
  - The groot 3.0 UI refresh comes along: one control height scale, rounder
    surfaces, toasts that follow dark mode, CodeMirror on the theme tokens, and
    the warm palette now lives in the shell (app.css keeps only chat tokens).
  - Fixes found on the way: a bot edit that only changed its skills or
    connections returned 500 under Drizzle; the login page showed the raw error
    instead of "Invalid email or password" with the fetch client; a server
    error message without a code (the terminal's, for one) was replaced by the
    generic fallback. `ApiError` now carries `fromServer` to tell the two apart.

- [#23](https://github.com/AshikNesin/tiny-agents/pull/23) [`d3edec4`](https://github.com/AshikNesin/tiny-agents/commit/d3edec495049d15abdd18b5c7832224ef4a25e93) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Adds durable per-bot memory (issue [#22](https://github.com/AshikNesin/tiny-agents/issues/22) phase A): a `memories` table with a typed lifecycle (active/superseded/archived/expired/deleted), a `memory` capability section that injects what a bot remembers about the owner into its prompt on every send, `Bot.memoryEnabled` with capture/injection gating, and REST CRUD under `/api/v1/bots/:id/memories` with tombstone deletes that block exact-text re-capture. Overflow archives the oldest active rows at a 100-row budget, never truncating new facts.
  
  Capture (phase B): idle chats arm a per-conversation debounce (2 minutes quiet or 6 owner turns); one gateway side-call reads the owner turns since the watermark through an anti-junk extraction contract, and code alone decides what lands — exact-text dedupe against tombstones, same-bot supersession, budget archive, watermark bump in one transaction. Trivial windows and peer/routine turns never trigger a call; faux mode and missing gateway config disable capture without affecting manual memories or injection.

- [`c9fa54e`](https://github.com/AshikNesin/tiny-agents/commit/c9fa54e1d052a234608dcded83decb5fe65bbf5e) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Add message steering: sending while a bot is replying no longer blocks. Enter (or the send button, which stays live beside Stop) submits the message as a steer that joins the running reply after its current tool round; Alt+Enter queues a follow-up answered by the next run. Held messages render inline as tagged bubbles ("Steering into the reply" / "Queued for the next reply") with a cancel (x) that withdraws them, survive a reload from the server's durable queue, and flow into the transcript once placed. Cross-bot deliveries keep the queued-follow-up behavior.

- [#98](https://github.com/AshikNesin/tiny-agents/pull/98) [`fea622e`](https://github.com/AshikNesin/tiny-agents/commit/fea622eaa18d350a1c0c5e3cfccda3960810d1fa) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Routines that can't do their job now say so instead of "succeeded". A run
  whose tool call was refused (nobody is there to approve it or type a sign-in),
  or that reports itself blocked (new `report_routine_blocked` tool, offered only
  in routine runs; routine conversations are told when to use it), is recorded
  as "needs attention" with the reason, on the Routines page and in the chat's
  run card. After three blocked runs in a row the routine pauses itself, the card
  says "Paused after 3 blocked runs: <reason>", and one notification goes out for
  the whole streak (blocked runs before that stay quiet). Resuming starts the
  count over, and any run that finishes normally resets it. Adds
  `Routine.blockedStreak` and `Routine.pausedReason` (migration
  `20261030160000_routine_blocked_runs`).

- [`ddedf15`](https://github.com/AshikNesin/tiny-agents/commit/ddedf1508f5cf1557b45ce75eebeaf274365f817) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The sandbox toolkit is configured out of the box: the app now defaults
  SANDBOX_HOST to the verified MagicDNS name (tiny-agents-vm) when the env
  variable is unset, so the capability is live after deploy without any env
  change. Setting SANDBOX_HOST still overrides — e.g. the Tailscale IP if
  MagicDNS breaks.

- [#46](https://github.com/AshikNesin/tiny-agents/pull/46) [`1b4cf57`](https://github.com/AshikNesin/tiny-agents/commit/1b4cf574edbd0a20f4cddae400b32f7419c617f3) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Describe an unreachable sandbox once: the terminal status no longer reads
  "Cannot reach the sandbox (Cannot reach the sandbox (…)). Is it online…? Is
  it online…?".

- [#98](https://github.com/AshikNesin/tiny-agents/pull/98) [`76a561b`](https://github.com/AshikNesin/tiny-agents/commit/76a561b24e6d65b27f43b37d33652122074cad04) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Terminal: opening the Terminal page no longer waits about 10 seconds for a
  prompt. Every terminal request used to open a fresh SSH connection to the
  sandbox (about 2 seconds each over the tailnet, three of them before the first
  prompt); listing, tickets and attaches now share one pooled connection that
  reconnects on its own and closes after five idle minutes, and getting a ticket
  no longer makes an extra round trip. A channel that stalls retires the shared
  connection so new work goes to a fresh one. The empty pane says "Connecting to
  sandbox…" until the first output arrives.

- [#98](https://github.com/AshikNesin/tiny-agents/pull/98) [`f4c0411`](https://github.com/AshikNesin/tiny-agents/commit/f4c0411840151a1782caa0fd15429e31d90de939) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A tool's run time no longer includes the time it waited for your approval.
  Opening a page you approved after a minute and a half used to read "117.2s";
  it now reads the tool's own time with the wait beside it, e.g.
  "15.1s · waited 1m 40s for you".

- [#98](https://github.com/AshikNesin/tiny-agents/pull/98) [`037e1aa`](https://github.com/AshikNesin/tiny-agents/commit/037e1aaa6a33c555ee83be692bcd93103c012384) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Chat: a message you queued (Alt+Enter) and one you steered in while the bot
  was replying no longer shows "No reply was produced for this message" when a
  single reply answers both. Back-to-back messages that share one reply now count
  as answered; a message the runtime recorded as unanswered (for example stopped
  before a reply started) is still flagged.

- [`1d6353a`](https://github.com/AshikNesin/tiny-agents/commit/1d6353a8b48b209d9d540750cee36b961029830a) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Custom gateway models declare their input modality: `vision: true` opts a model into image input, `vision: false` opts out, and `glm-5.3-flash` defaults to image-capable. pi-ai strips image blocks for models registered text-only ("image omitted: model does not support images"), which broke the see_image side-call in production; the transcriber now also declares image input on its resolved model defensively. Fixes the "I can't view images" replies on non-vision bots.
- Updated dependencies [[`4814aca`](https://github.com/AshikNesin/tiny-agents/commit/4814aca75211052126f2dfdd163f16ebbb6d50f0)]:
  - @tiny-agents/claude-worker@0.2.0
