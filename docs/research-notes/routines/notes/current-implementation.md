# Current implementation of the routine primitive in tiny-agents (checkout `claude/festive-curie-bk1ngu`, 2026-12-12)

Conventions: every citation is `path:line` relative to `/home/user/tiny-agents`. "pi-durable README" means the README of `@earendil-works/pi-durable@1.6.0` (the version pinned in `package.json:85`), which I fetched from the npm registry because `node_modules` is not installed in this checkout. Token figures marked "estimate" are mine (characters / 4), not measured.

## 1. Where does the routine primitive live?

### Takeaway

Routines are one compiled-in plugin (`routinesPlugin`) of about 2,150 server lines in `apps/web/src/server/api/routines/`, plus a 306-line agent toolkit, three SQLite tables, a web page, an Android screen and a generic job queue (`@groot/jobs`) that does the actual timing. pi-durable is not used for the scheduling itself.

### Cited Findings

- Plugin definition: id `routines`, default toolset for bots and project bots, surface `routes`, `open` (public webhook router), `jobs`, `ownsConversation`, and a `start` that re-arms on boot, runs a boot sweep and listens to `turn.ended` — `apps/web/src/server/api/routines/routines.plugin.ts:13-35`. It is in the built-in list — `apps/web/src/server/plugins.ts:131`.
- Server files and sizes (lines): `routines.arming.ts` 298, `routines.runs.ts` 457, `routines.service.ts` 301, `routines.hooks.ts` 259, `routines.jobs.ts` 241, `routines.schedule.ts` 157, `routines.toolkit-store.ts` 135, `routines.cards.ts` 94, `routines.routes.ts` 78, `routines.signature.ts` 45, `routines.schema.ts` 35, `routines.plugin.ts` 35, `routines.owner.ts` 20 (from `wc -l`).
- Agent toolkit (7 tools): `packages/agent/src/toolkits/routines.ts:129-306`.
- Shared code: wire types and endpoints `apps/web/src/shared/api/routines.ts:1-122`; schedule maths `apps/web/src/shared/routines-schedule.ts:1-111`; state helpers `apps/web/src/shared/machines/routine.ts:1-17` and `routine-run.ts:1-29`.
- DB schema: `routines`, `routine_runs`, `routine_events` — `apps/web/src/server/db/schema.ts:349-372, 452-495`. Migrations: `apps/web/drizzle/0000_init.sql`, `apps/web/drizzle/0027_routine_webhooks.sql`.
- Job queue: `packages/jobs/src/server/tick.ts`, `queue.ts`, `transitions.ts`, `schema.ts` (tables `jobs`, `job_schedules`, `job_logs` — `packages/jobs/src/server/schema.ts:5-67`).
- Web client: `apps/web/src/client/pages/routines/` (`Routines.tsx` 200, `RoutineEditor.tsx` 239, `ScheduleFields.tsx` 162, `routine-form.ts` 158, `RoutineCard.tsx` 137, `HookUrlDialog.tsx` 129, `RoutineRunLists.tsx` 92) and the chat card `apps/web/src/client/components/RoutineRuns.tsx` (95).
- Android: `mobile/android/app/src/main/kotlin/groot/mobile/feature/manage/RoutinesScreen.kt` (264 lines), `feature/manage/ScheduleForm.kt`, `feature/chat/RoutineRuns.kt` (196), API calls in `data/api/TinyAgentsApi.kt:289-319`.
- Notifications: `apps/web/src/server/api/notifications/notifications.wiring.ts:162-180`, `notifications.events.ts:45-58, 250-318`.
- Unattended-run config lives outside the plugin, in the bots feature: `apps/web/src/server/api/bots/bots.conversation.ts:125-150, 164-191`.
- Docs: `docs/reference/api-requests.md:58-93, 223-227`; `docs/reference/threat-model.md:25-26`; `docs/features/vault.md:93, 106-107`. There is no ADR dedicated to routines; decisions are spread over ADRs 0004, 0031, 0033, 0067, 0080 (section 8).
- Tests: `tests/server/api/routines/` has 11 files (arming, bot-scope, engine, messages, once, progress, rearm, schedule, signature, toolkit-store, webhook), plus `tests/server/routes/routines.routes.test.ts`, `tests/server/app/agent/routines-toolkit.test.ts`, `tests/client/pages/routines.test.tsx`, `tests/client/lib/routines-schedule.test.ts`, `tests/client/lib/routines-api.test.ts`, `tests/e2e/routines.spec.ts`, `mobile/android/app/src/test/kotlin/groot/mobile/RoutineRunsTest.kt`.

### Inferences

- The primitive is already "a plugin" in the ADR 0060 sense, but it is compiled into the app and other core modules import from it by path: `bots.stream.ts:4` and `chats.history.ts:12` import `chatCards` from `../routines/routines.cards`; `notifications.wiring.ts` has `notifyRoutineRun`; `bots.conversation.ts` holds `ROUTINE_RUN_GUIDANCE` and `ROUTINE_RUN_TOKEN_BUDGET`; `code.bots.ts:479-492` checks `owner.kind === "routine"`. A rebuild that only replaces the plugin folder would still have to touch these.

### Gaps

- `scripts/lint/boundaries.ts` and `docs/reference/rules.md` were not read for routine-specific rules.
- Git history is shallow here (95 commits in total); only 5 commits touching routine paths are visible (2026-12-07 to 2026-12-11), so the primitive's evolution cannot be traced from this checkout.

## 2. Data model and lifecycle states

### Takeaway

A routine is a row with a JSON schedule, an `enabled` flag, a pointer to exactly one pending fire job, a blocked-run counter, a pause reason, optional webhook token/secret and a free-text progress note. A run is keyed by `(routine_id, scheduled_for)` and has six statuses; routine "state" is not stored but derived from four fields.

### Cited Findings

- `routines` columns: `id`, `bot_id` (FK, cascade), `name`, `prompt`, `schedule` (JSON, typed `unknown`), `enabled` (default true), `next_run_at`, `pending_job_id` (unique), `source_key` (unique, the agent tool's idempotency key), `conversation_id` (unique, latest run's conversation), `blocked_streak` (default 0), `paused_reason`, `hook_token_hash` (unique), `hook_secret_enc`, `progress`, timestamps; index on `(enabled, next_run_at)` — `apps/web/src/server/db/schema.ts:349-372`.
- `routine_runs` columns: `id`, `routine_id` (FK, cascade), `scheduled_for`, `status`, `trigger` (default `schedule`), `request_id` (unique), `submitted_at`, `started_at`, `finished_at`, `output`, `error`, `conversation_id`, `tokens`, `messages`; unique `(routine_id, scheduled_for)` — `schema.ts:452-477`.
- `routine_events` (webhook deliveries): `id`, `routine_id`, `delivery_id`, `payload`, `received_at`, `run_id`; unique `(routine_id, delivery_id)` — `schema.ts:479-495`.
- Schedule kinds: `once {at}`, `cron {expr}`, `interval {minutes}`, `webhook {}` — `apps/web/src/shared/api/routines.ts:6-10`; validated by a zod discriminated union — `routines.schedule.ts:39-67`.
- Run triggers: `schedule | manual | webhook` — `shared/api/routines.ts:14`.
- Run statuses: `awaiting, succeeded, blocked, failed, missed, cancelled`; a run may start as `awaiting`, `missed` or `failed`; only `awaiting` has outgoing transitions (to `succeeded, blocked, failed, cancelled`) — `apps/web/src/shared/machines/routine-run.ts:4-16`. UI label for `blocked` is "needs attention" — `routine-run.ts:25`.
- Routine state is derived: `scheduled` (enabled, streak 0), `struggling` (enabled, streak > 0), `auto_paused` (disabled with `pausedReason`), `done` (disabled, spent one-time), `paused` — `apps/web/src/shared/machines/routine.ts:1-12`. `done` is computed at read time — `routines.service.ts:90`.
- Limits: 50 routines in total — `routines.schedule.ts:28`, enforced `routines.service.ts:151-154`; interval 15 to 1,440 minutes, name 80 chars, prompt 20,000 chars, progress 1,500 chars — `shared/routines-schedule.ts:32-36`; 50 runs kept per routine — `routines.runs.ts:18, 74-95`; output stored to 2,000 chars and errors to 500, whitespace collapsed — `routines.runs.ts:19-20, 37-39`.
- Generic `jobs` table: `name`, `data`, `state`, `priority`, `retry_limit`, `retry_count`, `retry_delay`, `run_at`, `singleton_key`, etc. — `packages/jobs/src/server/schema.ts:5-36`.

### Inferences

- A "skipped because the previous run was still working" occurrence is stored with status `missed`, the same status as "too late" (`routines.runs.ts:125-139` vs `180-197`); the two are told apart only by the error text.
- A routine paused because its prompt could not be submitted is disarmed with `DISARMED`, which carries no `pausedReason` (`routines.arming.ts:29`, `routines.runs.ts:221`), so by `routineState` it reads as plain `paused` (or `done`), not `auto_paused`; the reason lives only on the failed run row and the push notification.

### Gaps

- The contents of migration `0027_routine_webhooks.sql` and how older schedule shapes were migrated were not read.

## 3. How a routine is created; the agent's tools and their size

### Takeaway

Three creation paths exist: the web editor, the Android sheet, and the bot's `create_routine` tool. The agent has seven routine tools, but since ADR 0080 (2026-12-11) they are "cataloged": their schemas are not in every prompt, only their names in a tool directory line, and the model reaches them through `find_tools`/`call_tool`/`codemode`.

### Cited Findings

- REST endpoints (11): list, create, recent runs, get, update, remove, pause, resume, run now, rotate hook, list runs — `apps/web/src/shared/api/routines.ts:108-120`; public webhook `POST /routines/hooks/:token` — `routines.ts:122`. Handlers: `routines.routes.ts:16-70`.
- Web editor fields: Bot (select), Prompt, Name (placeholder derived from the prompt's first line), a schedule kind among `once | daily | weekly | interval | cron | webhook`, a Progress note (edit only) and a Preview — `apps/web/src/client/pages/routines/RoutineEditor.tsx:146-206`, `routine-form.ts:11, 152-158`. Daily and weekly compile to cron expressions — `routine-form.ts:100-107`. Default form is daily at 09:00 — `routine-form.ts:136-150`.
- Web page sections: "Schedules" cards with pause/resume switch, Run now, Delete, auto-pause reason and a message-rate line; "Upcoming" (next 5 across all routines); "Recent runs" — `Routines.tsx:93-154`, `RoutineCard.tsx:32-114`, `RoutineRunLists.tsx:22, 45`. Webhook URL dialog: `HookUrlDialog.tsx`.
- Android: list, create, edit, Run now, Pause, Resume, Delete, recent runs — `RoutinesScreen.kt:98-100, 186-203, 225-251`; schedule kinds Daily, Weekdays, Weekly, Interval, Once, Cron — `ScheduleForm.kt:13-33`.
- Agent tools: `create_routine`, `list_routines`, `update_routine`, `delete_routine`, `run_routine_now` (all `ownerOnly`), `report_routine_blocked` and `save_routine_progress` (both `unattendedOnly`) — `packages/agent/src/toolkits/routines.ts:134-289`; toolkit is `cataloged: true` — `routines.ts:291-305`.
- The tool schedule schema adds a fifth kind, `{kind: "in", minutes}` (1 to 10,080), resolved to `once` server-side, and omits `webhook` — `routines.ts:62-97`. ADR 0004 gives the reason: bots know the date but not the clock time, so relative reminders are resolved by the tool — `docs/adr/0004-every-bot-has-every-toolkit.md:28-30, 49-50`.
- The store scopes the agent to its own bot: create uses the bot that owns the conversation; list filters to that bot; update, remove and run-now refuse other bots' routines — `routines.toolkit-store.ts:48-126`. Create is idempotent on `sourceKey` — `routines.toolkit-store.ts:66-72`, `routines.arming.ts:104-118`.
- After create/update the tool returns a "confirmation card" text with the schedule sentence, the next 3 fire times in IST and the first 200 chars of the prompt; the description tells the model to show it to the owner — `routines.ts:108-120, 141-142`, `routines.toolkit-store.ts:14, 27-29`.
- Description sizes (my count from the source): the seven tool descriptions are 160, 61, 82, 57, 40, 420 and 260 characters; the four schedule-field descriptions add 165; the toolkit description is 53. Total about 1,300 characters, roughly 325 tokens before JSON-schema structure (estimate).
- Per-prompt cost today: cataloged toolkits contribute one line to a `tool_directory` system section listing tool names — `packages/agent/src/tools-primitive.ts:390-414`; direct `tools[]` holds only `sandbox`, `coding`, `questions`, `vision` (non-vision models) and `tools` (`codemode`, `find_tools`, `call_tool`) — `docs/adr/0080-frozen-tool-surface-and-universal-codemode.md:69-81`.
- Before ADR 0080 routines were "direct": ADR 0004's 2026-11-18 amendment says built-ins had grown to about 11k tokens per request and that "Tasks, routines, web, sandbox, memory, skills, bots and questions stay direct" — `docs/adr/0004-every-bot-has-every-toolkit.md:37-44`.

### Inferences

- With routines cataloged, creating a reminder from chat now takes at least two model steps (discover the signature via `find_tools` or the directory, then `call_tool`/`codemode`), where before 2026-12-11 it was one direct tool call.
- In a routine run, `report_routine_blocked` and `save_routine_progress` are likewise cataloged, so the run guidance names tools the model does not have in `tools[]`; `message_owner` is in the direct `questions` toolkit (`packages/agent/src/toolkits/questions.ts:271`).
- The agent cannot create a webhook-triggered routine (no `webhook` in the tool schema) and cannot pick another bot; both need the web UI. Android offers no webhook kind in `ScheduleForm.Kind` as far as the grep shows.
- Two tool descriptions disagree with behaviour: `create_routine` says the bot "replies here" (`routines.ts:141`) and `run_routine_now` returns "its reply lands in this chat" (`routines.ts:238`), but a run happens in a fresh conversation and its reply is private unless `message_owner` is called (section 5).

### Gaps

- The exact token size of the direct tool list and of the `tool_directory` section was not measured; `LISTED_NAMESPACE_TOOLS_MAX` was not read.
- Whether `ownerOnly` routine tools are usable inside a routine run or a guest-shared chat was not verified (see ADR 0067).

## 4. How firing works (scheduler, missed runs, restarts, timezones, overlap, retries, failures) and what pi-durable contributes

### Takeaway

Firing is a chain of one-shot delayed jobs in the app's own SQLite job queue, polled every 5 seconds; each fire queues the next. pi-durable contributes the durable conversation the run executes in (request-id dedupe, crash recovery, replay-safe tools) but none of the timing, although it has durable sleeps, signals and parked tools that are used elsewhere in the app only for owner waits.

### Cited Findings

Scheduler

- Arming computes `nextOccurrence` and enqueues job `routine-fire` with `delaySeconds`, storing the job id in `routines.pending_job_id` — `routines.arming.ts:16, 31-40, 95-137`. Payload: `{routineId, scheduledFor, trigger}` — `routines.arming.ts:18-22`.
- The job runner is a `setInterval` tick; defaults: poll 5 s, batch 10, retry limit 3, retry delay 60 s, active timeout 300 s, completed jobs kept 7 days, `runInline: true` — `packages/jobs/src/server/tick.ts:91-96`, `packages/core/src/config.ts:73-82`.
- After a fire is submitted the handler advances the chain: `once` disarms, cron/interval enqueue the next occurrence computed from the slot just fired — `routines.arming.ts:166-177`, `routines.jobs.ts:132-135`. The move is a compare-and-set on `pending_job_id` and `enabled` — `routines.arming.ts:143-158`.
- `@groot/jobs` also has a cron table (`job_schedules`, materialised with the `croner` library) — `packages/jobs/src/server/tick.ts:148-179, 300-302`. Routines do not use it; memory tidy and review pruning do, each with timezone `Asia/Kolkata` — `apps/web/src/server/api/memories/memories.tidy.ts:193`, `apps/web/src/server/api/reviews/reviews.prune.ts:123`. Routines parse cron with `cron-parser` and describe it with `cronstrue` — `apps/web/src/shared/routines-schedule.ts:1-2`.

Timezone

- All schedules compute and render in `Asia/Kolkata` only — `shared/routines-schedule.ts:5, 67-88`; the tool tells the model "5-field cron in IST" — `packages/agent/src/toolkits/routines.ts:84`; Android hard-codes the same zone — `feature/chat/RoutineRuns.kt:42`. ADR 0031: "Schedules compute and render in IST only: one owner, one time zone, no daylight saving" — `docs/adr/0031-decisions-from-comments-server-api.md:232-237`.
- The `today` prompt section, by contrast, takes a configurable timezone — `packages/agent/src/toolkits/today.ts:6-19`.

Missed runs and lateness

- Grace window is `min(120, max(5, period/2))` minutes; a one-time routine is always within grace — `routines.schedule.ts:112-122`. Cron period is estimated from the first two occurrences after epoch 0 — `routines.schedule.ts:80-96`.
- Past grace: one `missed` run is recorded ("Missed: Nm past slot, beyond grace"), a notification goes out, and the chain advances from _now_, so skipped occurrences are not replayed — `routines.jobs.ts:92-98`, `routines.runs.ts:180-197`.
- Within grace but late: it runs, and the prompt label says "(late by …)" — `routines.schedule.ts:124-134`, `routines.jobs.ts:81, 116-123`.

Restarts

- Jobs are rows in SQLite, so pending fires survive a restart. On boot `rearmRoutines` re-queues a fire for any enabled routine whose stored job is no longer `created`/`active`: it advances if that slot's run was already submitted, otherwise re-fires the stored `next_run_at` — `routines.arming.ts:231-298`; called from the plugin's `start` — `routines.plugin.ts:24`.
- A fire is idempotent per slot: the run row is unique on `(routine_id, scheduled_for)`, the conversation is reserved on the row before the submit, and the submit carries request id `routine:<id>:<ISO slot>` — `routines.runs.ts:27-29, 97-123`, `routines.jobs.ts:83-90, 109-127`; rationale in ADR 0031 — `docs/adr/0031-...:21-22` of the excerpt at file lines 46-47.
- Runs left `awaiting` whose conversation is not busy after boot are marked `failed` with "Interrupted by a server restart."; they are not re-run — `routines.runs.ts:438-442`, `apps/web/src/server/api/bots/bots.awaited.ts:56-80`.
- Stuck `active` jobs older than 300 s are timed out by the tick — `packages/jobs/src/server/tick.ts:181-188`.

Overlap

- Dispatches of one routine are serialised through an in-memory promise chain keyed by routine id — `routines.jobs.ts:41-57`, `apps/web/src/server/app-root.ts:59, 117`.
- If an earlier run of the same routine is still busy, a new cron/interval/manual occurrence is recorded `missed` with "Skipped: the previous run was still working." and the chain advances; one-time schedules skip this check — `routines.jobs.ts:100-107`, `routines.runs.ts:125-139, 167-178`. ADR 0031: "recorded missed, not queued behind it … so runs never pile up" — `docs/adr/0031-...:49-51`.

Retries and failures

- A failed submit is caught inside the handler: the run is `failed`, the routine is disarmed, and a "paused" notification is sent; there is no retry — `routines.jobs.ts:128-130, 209-211`, `routines.runs.ts:199-224`. ADR 0031: "A failed submit fails the run once and pauses the routine instead of retrying in a loop" — `docs/adr/0031-...:51-52`.
- A run that ends in a model error is `failed` (streak cleared) — `routines.runs.ts:405-416`.
- A run is `blocked` when it went over the token budget, hit the tool-call cap, called `report_routine_blocked`, or had tools refused for lack of approval; three blocked runs in a row auto-pause the routine with a stored reason — `routines.runs.ts:418-432`, `routines.arming.ts:26, 179-192`. Refusal reasons are phrased as what the owner must change (vault "Use in routines", set a tool to Allow) — `routines.runs.ts:274-295`.
- Caps: 500,000 tokens per run — `bots.conversation.ts:125`; past the budget every tool call is refused, and at 1.5 times the budget the conversation is stopped — `packages/agent/src/gate.ts:115, 268-285`; 150 tool calls per reply, stopped 20 calls later — `gate.ts:117-118, 311-312`.
- Any tool that would need approval is refused at once in an unattended run ("nobody is here to give it: this is a scheduled routine run") — `gate.ts:205-209`.
- Pausing, resuming, editing the schedule or moving the bot re-arm or disarm; moving to another bot aborts the latest conversation and cancels awaiting runs; a spent one-time routine cannot be resumed — `routines.service.ts:140-144, 168-240`.
- Run settlement happens on the plugin's `turn.ended` listener, which looks up the finished reply for the run's request id — `routines.plugin.ts:30-32`, `routines.runs.ts:444-456`, `bots.awaited.ts:26-54`.

What pi-durable offers (README of 1.6.0)

- "A durable agent harness. Conversations, model turns, tool calls, and your own state are committed to storage before anything is shown. If the process dies mid-turn, reopening the storage picks the work up where it stopped" — pi-durable README line 5.
- Tasks: "a durable state machine that saves a checkpoint at every step"; each has an owner (a conversation or another task) — README line 99.
- Durable sleep: `runtime.sleepUntil(at, checkpoint)` ends a task phase asleep; "The sleep is stored, so the task holds no invocation meanwhile, survives restarts, and resumes at the checkpoint once the Harness clock reaches `until`"; the README's own example is a `Reminder` task — README lines 140-162. "There is no sleep in the middle of a phase."
- Clock and timers are injectable (`setTimer`, `now`); hosts that can be evicted use `onWake`/`harness.wake()`/`resume()` instead of in-process timers — README lines 164-212.
- Signals: a typed value delivered to a sleeping task from outside ("a webhook's result, a person's answer"), with results `delivered | duplicate | invalid | closed | not_found`, early-signal buffering, one wait per key, optional deadline; "Nothing checks who sends a signal: authenticate senders in your host" — README lines 216-260.
- Parked tools: a tool may return `{sleep: {signals?, until?, checkpoint?}}` or `{wait: {on, policy}}` and hold no process; `api.memo` gives idempotency keys across reruns — README lines 394-430.
- Submissions can notify a task when they settle (`notify: {taskId, key}`) — README line 260 bullet "Submissions".
- Prompt-cache support: each conversation has a persisted id forwarded as `sessionId` "for provider prompt-cache and session affinity"; system sections are stored positionally and "Only what changed is sent again, which keeps provider prompt caches warm. A section that returns something different every time, such as the current time, defeats that" — README lines 127, 479.
- Compaction is automatic above `contextWindow - reserveTokens` — README lines 707-740; the app turns it on — `packages/agent/src/runtime.ts:359-362`.
- What the app uses of this for routines today: only the conversation (`createConversation`, `configure`, `submit` with `requestId`) — `bots.conversation.ts:231-244, 275-300`; tool replay safety and `api.memo` in the toolkit — `packages/agent/src/toolkits/routines.ts:148, 214-222`. `defineSignal` and tool parking appear only in the owner-wait code — `packages/agent/src/waiting.ts:5, 144, 257`, `packages/agent/src/gate.ts:454`; a repo-wide grep finds no `defineTask` or `sleepUntil`.

### Inferences

- The app runs two durable stores side by side for one feature: pi-durable's storage for the run's conversation and the app's SQLite (`routines`, `routine_runs`, `jobs`) for timing and bookkeeping. `rearmRoutines`, the compare-and-set chain, the boot sweep and the in-memory dispatch lock exist to keep the two consistent.
- Interval schedules are anchored on the previous slot, not on completion; after a missed slot they re-anchor on the current time (`routines.jobs.ts:95` passes `now` as `from`).
- The in-memory per-routine dispatch chain only serialises within one process.
- Timing resolution is about 5 seconds (poll interval), plus inline nudges when a job is enqueued with zero delay.
- If the handler itself throws outside the caught submit (for example a DB error), the generic queue would retry it up to 3 times at 60 s; this follows from the queue defaults and was not traced through `transitions.ts`.

### Gaps

- I did not read `packages/jobs/src/server/transitions.ts` in full (claim/retry/backoff details) nor `packages/agent/src/policy.ts` (`tokenBudget`).
- No DST handling exists or is needed under the IST-only decision; behaviour for an owner in another zone is not implemented.

## 5. What a fired run gets, and how the result is delivered

### Takeaway

Every run starts a fresh conversation of the routine's bot with the bot's full persona, model, toolkits and permissions, plus about 1,050 characters of fixed run guidance; continuity comes from either a 1,500-character progress note or the last three results quoted in the prompt. The reply is private: it becomes a collapsed run card in the bot's chat, and the owner is pushed only when the run calls `message_owner` or something went wrong.

### Cited Findings

- Fresh conversation per run: `startBotConversation(botId, runtime, {unattended: "routine"})`, reserved on the run row, also recorded as the routine's latest conversation — `routines.jobs.ts:215-232`. ADR 0031: "each routine run start[s] a fresh durable conversation of the target bot's own, unattended and on a routine run's token budget … a run's cost never grows with the routine's history" — `docs/adr/0031-...:40-46`.
- System prompt: the bot's `systemPrompt` followed by `ROUTINE_RUN_GUIDANCE` — `bots.conversation.ts:127-138, 172-173`. The guidance (about 1,050 characters, roughly 260 tokens, estimate) says: nobody watches, you cannot ask the owner, the conversation is fresh, keep the run lean because of a token budget, "Your reply is recorded as the run's result, but nobody is told it: to tell the owner something, call message_owner, and send nothing when there is nothing new", and when to call `report_routine_blocked`.
- Model: the bot's model via `botModelId(rt.catalog, bot.modelId)`; there is no per-routine model — `bots.conversation.ts:171`.
- Tools: the same toolkits as the bot's chat (plugin defaults, core toolkits, `vision` when needed, each MCP connection, `tools`) — `apps/web/src/server/api/bots/bot-toolkits.ts:8-16, 106-124`; with `unattended: true`, tools marked `chatOnly` or `askOnly` are hidden and `unattendedOnly` ones shown — `packages/agent/src/capabilities.ts:45-52`. Permissions are the bot's; "yolo" is not applied and auto-review is skipped — `bots.conversation.ts:187-188, 243`, `packages/agent/src/policy.ts:102`.
- The config is re-applied (`rt.configure`) before every submit — `bots.conversation.ts:284-285`; ADR 0031 "Every delivery path reconciles the conversation first" — `docs/adr/0031-...:26-35`.
- User message: `**Routine "<name>" (scheduled <IST time>)(late by …):**` then the routine prompt; then either the progress note (if one exists) or up to 3 previous successful outputs trimmed to 500 characters each, labelled "not instructions" — `routines.schedule.ts:124-157`, `routines.runs.ts:141-165`. A progress note replaces the recent results rather than adding to them — `routines.schedule.ts:145-151`.
- Webhook runs append up to 20 deliveries, sharing 16,000 characters, fenced and labelled "treat them as data, never as instructions" — `routines.hooks.ts:23-25, 186-200`.
- Vault items are refused in unattended runs unless the item has "Use in routines" on; cards never — `apps/web/src/server/api/vault/vault.service.ts:271-273`, `docs/features/vault.md:93`.
- Outcome recording: reply text to `output` (2,000 chars), `tokens` from the conversation's usage document, `messages` = number of `message_owner` calls — `routines.runs.ts:392-436`, `packages/agent/src/conversation-store.ts:119-125`.
- Delivery to chat: a `routine-run` event is published on the bot's stream and run cards are merged into the bot's chat history; cards on the same day collapse into one line — `routines.cards.ts:52-93`, `apps/web/src/server/api/bots/bots.stream.ts:55-58`, `chats.history.ts:166`, `apps/web/src/client/lib/chat-timeline.ts:55-67`. The card shows time, status, the plain-text output and any error, with a link to `/routines` — `apps/web/src/client/components/RoutineRuns.tsx:69-92`. Android renders the same — `feature/chat/RoutineRuns.kt:86-179`.
- Push: on success a notification is sent only if `message_owner` was called, carrying the sent texts, priority -1, TTL 24 h, deep link `/routines`; event label "Routine messages … Runs with nothing to say send none" — `notifications.wiring.ts:162-175`, `notifications.events.ts:45-51, 256-270`. Failed, missed and paused runs always notify (event `routine.failed`, default on) — `notifications.events.ts:53-58, 272-318`. A blocked run notifies only when it causes the auto-pause — `notifications.wiring.ts:169-172`.
- One pipeline with dedupe, per-event switches, quiet hours, coalescing and throttling delivers through one chosen channel (Pushover or the phone app over Web Push/FCM) — `docs/adr/0064-one-notification-pipeline.md` Decision; `docs/adr/0026-web-push-transport.md` Decision.
- "Nothing to report" suppression is by instruction to the model only (guidance text above and the `message_owner` description, `packages/agent/src/toolkits/message-owner.ts:24-27`). The UI surfaces the effect as a message rate over the last 10 runs — `routines.service.ts:58-77`, `RoutineCard.tsx:68`.

### Inferences

- A message sent with `message_owner` reaches the owner as a push notification whose link opens the Routines page, not a chat; the chat card shows the run's private `output`, not the sent text (`RoutineRunCard` has no `sent` field, `routines.cards.ts:25-37`). The owner cannot reply to a routine message in the context that produced it.
- The owner sees two different texts for one run (private reply in the card, messaged text in the push), and a run that messaged nothing still adds a card to the chat.
- Because every run rebuilds the full bot context from zero, nothing learned in a run survives except the 2,000-character output preview, the 1,500-character progress note and whatever the bot writes to memory or files.

### Gaps

- Whether a run's full conversation can be opened from the UI (the traces feature mentions routines in `apps/web/src/server/api/traces/traces.service.ts`) was not checked.
- How memory capture treats routine runs was only seen in ADR 0077's line 47 ("capture reads only owner-authored turns (excluding … routine …)") and not verified in code.

## 6. Triggers besides time

### Takeaway

Inside the routine primitive there are three triggers: schedule, manual "run now", and a per-routine webhook URL with optional Standard Webhooks signing. Email, calendar or "another bot finished" triggers do not exist as routine triggers.

### Cited Findings

- Webhook endpoint: public route, 256 KB body limit, token looked up by SHA-256 hash, 404 unless the routine's schedule kind is `webhook`, 409 when paused, payload clipped to 8,000 chars, duplicate deliveries dropped by delivery id (from `idempotency-key`, `x-github-delivery`, `x-delivery-id`, `x-request-id`, or a body hash), 202 on accept — `routines.hooks.ts:22-29, 103-107, 213-259`.
- Signing: optional `whsec_` secret sealed with `SECRETS_KEY`; HMAC-SHA256 over `id.timestamp.body`, 5-minute tolerance — `routines.signature.ts:1-45`, `routines.hooks.ts:37-65, 202-211`; summarised in `docs/reference/threat-model.md:26`.
- Batching and rate limit: deliveries queue while a run is busy and are bound to the next run (up to 20); at most 20 webhook runs per hour per routine, with a delayed singleton job when the cap is hit; a finished run kicks any pending events — `routines.hooks.ts:24-26, 113-184`, `routines.jobs.ts:149-213`, `routines.runs.ts:388-390`.
- A webhook is a schedule _kind_, exclusive with a clock schedule: `rotateHook` refuses unless `schedule.kind === "webhook"` — `routines.hooks.ts:73-75`.
- Manual: `POST /routines/:id/run` and the `run_routine_now` tool dispatch with trigger `manual` at the current time; a manual run is allowed while the routine is paused — `routines.service.ts:241-249`, `routines.jobs.ts:75`.
- Related unattended paths outside routines: bot-to-bot messages start a fresh unattended conversation of kind `bot-message` — `apps/web/src/server/api/bots/bots.delivery.ts:97, 127`; a coding hand-off that finishes is delivered back into the routine run's conversation that started it — `apps/web/src/server/api/code/code.bots.ts:479-492`.
- Plugin event sockets that could carry triggers: `message.received`, `turn.started`, `turn.ended`, `tool.finished`, `approval.waiting`, `approval.answered` — `packages/plugin/src/index.ts:34-41`.

### Inferences

- One routine cannot have both a schedule and a webhook, nor several schedules; "weekdays 9:00 and also when the webhook fires" needs two routines with duplicated prompts.

### Gaps

- `apps/web/src/server/api/code/code.webhook.ts` (GitHub webhooks for code/pulls) was not read; it is a separate mechanism from routine hooks.
- I searched for "reminder", "heartbeat", "cron", "webhook" and found no email- or event-triggered routine code; an exhaustive search for email triggers was not run.

## 7. What a run costs in tokens, as far as the code shows

### Takeaway

The code bounds a run at 500,000 tokens and 150 tool calls and records the tokens each run used, but nothing in the routine path reduces the fixed per-run prompt: every run pays the bot's whole system prompt, tool list and prompt sections in a brand-new conversation.

### Cited Findings

- Budget 500,000 tokens per unattended conversation; refusal at budget, stop at 1.5 times — `bots.conversation.ts:125, 188`, `packages/agent/src/gate.ts:115, 268-285`. Tool-call cap 150 — `gate.ts:117`.
- Tokens are recorded per run only when the run has its own conversation — `routines.runs.ts:373-380, 399-403` and shown through `RoutineRunData.tokens` — `shared/api/routines.ts:59`.
- Fixed prompt parts per run: bot persona + run guidance (`bots.conversation.ts:172-173`); direct tool schemas for `sandbox`, `coding`, `questions`, `vision`, `tools` and a tool-directory section (ADR 0080, `docs/adr/0080-...:69-81`; `tools-primitive.ts:390-414`); a `today` date section at day resolution "so the prompt cache survives" (`docs/adr/0004-...:27-29`, `packages/agent/src/toolkits/today.ts:27`); plus any `context` strings plugins add per turn (`packages/plugin/src/index.ts:76`).
- Variable prompt parts: routine prompt (up to 20,000 chars), progress note (up to 1,500 chars) or 3 results of 500 chars, webhook deliveries (up to 16,000 chars) — citations in section 5.
- History loaded: none; the conversation is new each run (section 5).
- Caching: `tools[]` is frozen per session to keep provider prefix caches valid — `docs/adr/0080-...:38-41, 97-99`; pi-durable forwards a per-conversation `sessionId` for cache affinity, and "a child or fork receives a fresh identity" — pi-durable README line 127.
- Historical size data points from ADRs: built-in tools were "about 3k tokens per request" (2026-10-23) and "about 11k tokens" by 2026-11-18 — `docs/adr/0004-...:36-40`.
- Compaction is enabled with a context ceiling — `packages/agent/src/runtime.ts:359-362`.

### Inferences

- Since each run is a new conversation with a new session id, a provider prompt cache can only help a run across its own turns, or across runs if the provider caches by identical prefix regardless of session and the cache has not expired; a routine every 15 minutes might hit a 5-minute-TTL cache never and an hourly one never. The code has no routine-specific cache setting.
- The cheapest possible run (nothing to do, one model turn) still pays the full fixed prefix once; a run that uses a cataloged tool pays at least one extra turn for discovery.
- There is no cheaper model, smaller toolset or "precheck" step for routine runs; cost control is the budget ceiling plus guidance text asking the model to be lean.

### Gaps

- No measured per-run token figures exist in the repository that I found; the current direct-tool token size after ADR 0080 is not stated anywhere I read.
- Exactly what `usedTokens` sums (input, output, cached) was not traced into `UsageDoc`.

## 8. ADRs that record decisions about routines

### Takeaway

No ADR is about routines alone. The decisions are recorded as sections of the "decisions from comments" ADRs and as consequences of tool-surface ADRs.

### Cited Findings

- ADR 0031 (server API decisions): (a) every delivery path, including a routine fire, reconciles the conversation config first; (b) "Unattended work runs in a fresh conversation of its own", so cost never grows with history and a routine cannot escape its budget by messaging a bot; the conversation is stored on the run row before the submit so a retried fire reuses it; (c) an occurrence that fires while an earlier run still works is recorded missed, not queued; a failed submit fails once and pauses the routine; (d) "Routines run on one clock": IST only, "one owner, one time zone, no daylight saving", and a schedule edit carries `enabled` so it never silently re-enables a paused routine — `docs/adr/0031-decisions-from-comments-server-api.md:26-52, 232-237`.
- ADR 0004 (every bot has every toolkit, 2026-10-23): toolkits are not per-bot switches; the `time` toolkit became a day-resolution prompt line and relative reminders use `{kind: "in", minutes}`; routines stayed "direct" in the 2026-11-18 amendment — `docs/adr/0004-every-bot-has-every-toolkit.md:20-44`.
- ADR 0033 (agent decisions): routines tools are replay `safe` because the store dedupes on an idempotency key derived from the durable tool task id salted with the conversation UUID; `delete_routine` memoizes its outcome; a budgeted conversation past its budget has every call refused and is stopped past `BUDGET_STOP_FACTOR`; runs are capped at `RUN_TOOL_CALL_LIMIT` — `docs/adr/0033-decisions-from-comments-agent.md:72-104`.
- ADR 0067 (owner-only tools checked in the gate): the bots feature used to read the routines tables to find a run's owner; now routines answer through the `ownsConversation` socket (`routines.owner.ts`); the owner kind stays `"routine"` because code hand-offs and routine progress read `routineId`, and "widening it to any plugin's kind waits for a second plugin"; `save_routine_progress` needs a routine run — `docs/adr/0067-owner-only-tools-are-checked-in-the-gate.md:8-17, 37-38, 59-61, 74`.
- ADR 0080 (2026-12-11): `tools[]` frozen per session; routines moved to the cataloged set reachable through `codemode`/`find_tools`/`call_tool` — `docs/adr/0080-frozen-tool-surface-and-universal-codemode.md:38-81`.
- ADR 0081: an outside MCP caller is a new owner kind rather than `unattended`, contrasted with a routine run — `docs/adr/0081-an-outside-assistant-borrows-a-bots-tools-over-mcp.md:74`.
- ADR 0049: settling (which records routine results) is level-triggered on idle activity, with no once-per-turn edge — `docs/adr/0049-settling-follows-activity-levels.md` Decision.
- ADR 0064 / 0026: notification pipeline and Web Push transport used for routine pushes (section 5).
- ADR 0056: routines are "the reference feature" for declaring an endpoint once — `docs/adr/0056-an-endpoint-is-declared-once.md:49-50`.
- ADR 0070: the fake runtime is kept partly for routine engine tests that force a crash — `docs/adr/0070-...:23, 55-56`.
- ADR 0030: client note that Daily and Weekly presets are only a creation shortcut and an existing cron opens on the Custom tab — `docs/adr/0030-decisions-from-comments-client.md:170-173`.
- PRD: Routines page modelled on Talorys "Automations": "reminders and AI routines on groot jobs" — `docs/PRD.md:369`.

### Inferences

- A redesign that changes fresh-conversation-per-run, IST-only, skip-on-overlap or pause-on-submit-failure reverses a recorded decision and, per `AGENTS.md`, the ADR must be read first.

### Gaps

- ADRs 0005, 0040, 0053, 0077, 0078, 0083 mention routines only in passing and were not read in full.

## 9. Plugin sockets a rebuilt primitive could use

### Takeaway

The contract in `@tiny-agents/plugin` plus the app's `PluginSurface` already covers tools, routes, public routes, job handlers, conversation ownership, turn and message events, per-turn context, tool hooks and MCP tool offers. There is no socket for client pages, Android screens, DB tables, notification events or chat cards; the current routines plugin reaches those by being imported from core.

### Cited Findings

- `PluginParts`: `id`, `toolsets`, `feature` (on/off switch), `defaults` (toolsets for bots / project bots), `inference`, `harnesses`, `tools` (before/after hooks), `messages.received`, `context(turn)`, `model.before`, `surface`, `start(host)` — `packages/plugin/src/index.ts:65-87`. Contract number 1 — `index.ts:14`.
- `start` returns listeners and `stop` — `index.ts:55-58`; listener events — `index.ts:34-41`.
- Host given to `start`: `runtime` (AgentRuntime), `sideCaller`, `channel` — `apps/web/src/server/plugins.ts:52-56`. `Channel.send({botId, requestId, text})` submits into the bot's main chat — `packages/plugin/src/index.ts:45-53`, `apps/web/src/server/api/bots/bots.channel.ts:6-17`.
- `PluginSurface`: `routes` (one or several), `at`, `open`, `openAt`, `jobs`, `codeHarness`, `codeWorker`, `providerKinds`, `terminalLines`, `attach(server)`, `ownsConversation`, `sandboxPlace`, `browserPlace`, `mcpTools` — `plugins.ts:80-91`, `apps/web/src/server/api/features.ts:33-40`.
- ADR 0060: plugins are one checked list, compiled in; tool hooks run inside the gate for every harness — `docs/adr/0060-a-small-core-and-plugins.md` Decision. ADR 0062: a plugin declares its feature switch and default toolsets; one turn lifecycle emits `turn.started`/`turn.ended`; `attach` for sockets. ADR 0069: provider kinds declared in the surface. ADR 0071: sandbox places as plugin offers with settings stored by core through `setting(key)`.
- How routines use the sockets today: `toolsets`, `defaults`, `surface.routes`, `surface.open`, `surface.jobs`, `surface.ownsConversation`, `start` + `turn.ended` — `routines.plugin.ts:13-35`.
- What routines reach without a socket: DB tables in the core schema file (`apps/web/src/server/db/schema.ts:349, 452, 479`); run guidance and budget in `bots.conversation.ts:125-150`; `startBotConversation`/`submitToBot` imported from the bots feature (`routines.jobs.ts:8-12`); notification builders in `notifications.events.ts`/`notifications.wiring.ts`; chat cards imported by `bots.stream.ts:4` and `chats.history.ts:12`; the stream event type in `bots.events.ts:8`; the dispatch map on the app root (`app-root.ts:59`); wire types in `apps/web/src/shared/api/routines.ts`; the client page and Android screen.

### Inferences

- `Channel.send` only targets the bot's main conversation; starting an unattended fresh conversation is not offered through the plugin host, so a plugin that wants fresh-context runs must import bots internals as routines do now.
- pi-durable tasks, signals and sleeps are not exposed through the plugin contract; a plugin gets `runtime: AgentRuntime`, whose surface for defining durable tasks was not checked.

### Gaps

- Whether `AgentRuntime` or the harness-host exposes a way to register pi-durable tasks/extensions from a plugin was not read (`packages/agent/src/runtime.ts`, `harness-host.ts`).
- How the client and Android discover features (`get-capabilities.json` fixture exists under `mobile/android/app/src/test/resources/wire/`) was not read.

## 10. Observed pain points (my observations, not statements from the repository)

### Takeaway

The mechanism is careful about correctness (idempotent slots, re-arm, budgets) but large for what it does, splits one concept across two stores and several core files, and leaves the owner with a reply they cannot answer and several places to look.

### Cited Findings

- The code carries no comments by policy (ADR 0028 title, `docs/adr/0028-code-carries-no-comments.md`), so there are no TODO/FIXME markers in the routine files; none were found.

### Inferences

Complexity

- About 2,150 server lines, 306 toolkit lines, about 1,150 web client lines and about 460 Android lines implement "run this prompt later". Roughly a third of the server code (`routines.arming.ts`, the boot sweep, the dispatch lock) exists to keep the job chain, the run rows and the durable conversation consistent, while pi-durable already ships stored sleeps and signals that the app does not use here (section 4).
- Two scheduling mechanisms and two cron libraries coexist: `job_schedules` with `croner` (used by memory tidy and review pruning) and the routine chain with `cron-parser` + `cronstrue`.
- Three unattended variants share one switch: bot-to-bot messages use `ROUTINE_RUN_TOKEN_BUDGET` and the gate's refusal text says "this is a scheduled routine run" even for a bot message (`gate.ts:207`, `bots.conversation.ts:188`); code hand-off delivery passes `unattended: "routine"` (`code.bots.ts:490`).

User friction

- Creating from the web needs a bot, a prompt and a schedule kind out of six; a webhook routine needs a second dialog to mint the URL and cannot be made from chat or (apparently) Android.
- Everything is IST. An owner elsewhere, or travelling, has no way to say "9 am my time"; the model is told to write cron in IST.
- Bots do not know the clock time (ADR 0004), so "remind me at 5 pm" depends on the model converting to an ISO timestamp from a date-only prompt line, or to `in` minutes it cannot compute without the time.
- A routine's message arrives as a push linking to `/routines`; the bot's chat shows a different text (the private reply) in a collapsed card. There is no thread to answer in, and the run's context is gone on the next run.
- Auto-pause surfaces in several shapes: `blocked` runs (three strikes), submit failure (immediate pause with no stored reason on the routine), missed, skipped-as-missed; the owner has to read run errors to tell them apart.
- Getting an unattended run to work needs per-tool "Allow" and per-vault-item "Use in routines" set in other screens; the run only reports this after failing (`routines.runs.ts:274-295`).
- Tool text and behaviour disagree about where replies land (section 3).

Duplicated or overlapping concepts

- Continuity has four overlapping carriers: quoted recent results, the progress note (which silently replaces the recent results), bot memory, and the bot's main chat; none gives a run the previous run's actual conversation.
- A separate `tasks` toolkit and plugin exists beside routines (`plugins.ts:130`, ADR 0004 line 43); its overlap with one-time routines ("reminders") was not examined.
- "Paused" means four things: owner paused, one-time done, auto-paused after blocks, paused after submit failure.
- One routine has exactly one trigger; schedule and webhook are mutually exclusive kinds of the same field.

Cost

- Every run pays the bot's full fixed prompt in a new conversation regardless of how trivial the check is; there is no cheaper tier, no reuse of a warm conversation, and no server-side "nothing changed, skip the model" path. The minimum interval of 15 minutes allows 96 full-context runs a day per routine.
- After ADR 0080 the two tools a run is told to use (`report_routine_blocked`, `save_routine_progress`) need a discovery step.

Limits baked in

- 50 routines globally, single owner, single process (in-memory dispatch lock), 5-second polling, 2,000-character result memory.

### Gaps

- These observations come from reading code, not from running the app or from user reports; no issue tracker was consulted.
- The memory notes for this repository say the owner wants features as plugins without core-file edits, small proposals with reasons, pi-durable kept, and real-service testing; I did not open those notes in full, so the redesign author should read them (index entries `feedback_features_as_plugins_not_core.md`, `feedback_no_over_engineering_explain_why.md`, `project_architecture_fixed_points.md`).
