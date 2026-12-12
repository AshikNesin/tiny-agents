# Scheduled, recurring and event-triggered work in open-source personal assistants other than OpenClaw (state on 2026-12-12)

How to read these notes:

- "Code" means I read the file on the default branch on 2026-12-12. "Docs" means the project's own documentation. "Third party" means a mirror, blog or search-result summary that I did not confirm against code.
- Sections are one per project. Each has Takeaway, Cited Findings (grouped by the key questions), Inferences and Gaps. The last two sections are the comparison table and the list of design ideas.
- GitHub's API and issue search were not reachable from this session, so "problems users report" rests mostly on issue numbers quoted in code comments, on the projects' own troubleshooting text, and on one page of the Hermes issue list. I found no usable Reddit or Hacker News threads. Treat that question as weakly answered throughout.

---

## 1. Hermes Agent (Nous Research)

### Takeaway

Hermes has the most developed cron system of the group: a single `cronjob_manage` tool with free-text schedules, three ways to avoid a model call before it happens (script-only job, `wakeAgent` gate, change-detecting monitor), a `[SILENT]` token to suppress delivery after it happens, and a fresh session per run. Its cost is size: the scheduler is several hundred kilobytes of Python spread over about twenty modules, and many of its guards exist because of bugs named in the code comments.

### Cited Findings

**Schema and storage**

- A stored job has: `id`, `name`, `prompt`, `skills` (and legacy `skill`), `model`, `provider`, `base_url`, `script`, `no_agent`, `monitor_script`, `monitor_url`, `monitor_state`, `context_from`, `schedule` (parsed) and `schedule_display`, `repeat: {times, completed}`, `enabled`, `state`, `paused_at`, `paused_reason`, `created_at`, `next_run_at`, `last_run_at`, `last_status`, `last_error`, `last_delivery_error`, `last_delivery_unverified`, `last_failure`, `failure_streak`, `deliver`, `origin`, `enabled_toolsets`, `workdir`. Optional keys are written only when set: `attach_to_session`, `reasoning_effort`, `failure_deliver`, `interpreter`, `timezone`, `grace_minutes`, `catch_up`, `wrap_response`. — [cron/jobs.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/jobs.py)
- Jobs live in one JSON file, `~/.hermes/cron/jobs.json`. Run output is saved as files under `~/.hermes/cron/output/<job_id>/`. There is also an execution ledger `~/.hermes/cron/executions.db`, a token log `~/.hermes/cron/usage_audit.jsonl`, and a tick lock `~/.hermes/cron/.tick.lock`. — [Cron docs](https://hermesagent.com/docs/user-guide/features/cron)
- Schedule forms accepted as one string: interval (`30m`, `every 2h`), one-shot by duration (`in 30m`), natural day and time (`every monday 9am`, `weekdays at 9am`), cron syntax, and an ISO timestamp. The tool description tells the model to use `in 30m` for reminders and "do NOT hand-compute an absolute timestamp". — [tools/cronjob_tools.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/tools/cronjob_tools.py)
- Timezone defaults to `timezone:` in `config.yaml`. A per-job IANA `timezone` pins the wall clock for cron expressions. Interval jobs ignore the pin. — [Cron docs](https://hermesagent.com/docs/user-guide/features/cron)
- `repeat` defaults to once for one-shots and forever for recurring jobs. — [Cron docs](https://hermesagent.com/docs/user-guide/features/cron)
- Model precedence is per-job pin, then `cron.model` / `cron.model_provider`, then the main model. Fallback providers apply only to unpinned jobs. — [Cron docs](https://hermesagent.com/docs/user-guide/features/cron)
- The agent-facing tool deliberately cannot set `model`, `provider` or `base_url`. The code comment: "per-job inference pins are user-owned ... the agent must not point unattended spend at a different model". — [tools/cronjob_tools.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/tools/cronjob_tools.py)

**Creation flow**

- Three entry points: the `/cron add` slash command, the `hermes cron create` CLI, and chat, where the model calls `cronjob_manage` with `action` one of create, list, update, pause, resume, remove, run, cancel. — [Cron docs](https://hermesagent.com/docs/user-guide/features/cron)
- Only `schedule` and `prompt` are required on create. Delivery defaults to the chat the job was created from (`origin`), or `local` (file only) from the CLI. — [tools/cronjob_tools.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/tools/cronjob_tools.py); [cron/jobs.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/jobs.py)
- A job can be created paused with an auditable `paused_reason` ("Created paused; awaiting operator approval." is the default text). — [cron/jobs.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/jobs.py)
- The tool description tells the model: "Prefer updating an existing job over creating near-duplicates" and "always list first — never guess job IDs". — [tools/cronjob_tools.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/tools/cronjob_tools.py)

**What a fired run sees**

- Every run is a fresh agent session with no chat context. The tool description states "prompts must be self-contained" and that runs "cannot ask questions". — [tools/cronjob_tools.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/tools/cronjob_tools.py)
- The agent is built with `platform="cron"`, `skip_memory=False`, `load_soul_identity=True`, and `skip_context_files=not bool(workdir)`: memory and the persona file always load, project context files (AGENTS.md and similar) load only when the job has a `workdir`. — [cron/scheduler.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler.py)
- The prompt is assembled as: a fixed cron hint, a line giving this fire's wall-clock time, any `context_from` output, attached skill bodies, then the job prompt. — [cron/scheduler_prompt.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler_prompt.py)
- The fixed hint tells the model four things: the final response is delivered automatically so do not call `send_message`; reply exactly `[SILENT]` when there is nothing new; put `[CRON_FAILURE]` on the first line to record a failed run; and "NEVER create or update a cron job because of recurring or future-schedule language in the task prompt". — [cron/scheduler_prompt.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler_prompt.py)
- Tools: per-job `enabled_toolsets` wins, else the `cron` platform toolset config. The `messaging` and `clarify` toolsets are always removed, and `cronjob` is removed by default. — [cron/scheduler.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler.py)
- `context_from` prepends the latest non-silent output of one or more other jobs, capped at 8,000 characters each (head and tail kept). `continuity=true` does the same with the job's own previous output. Error text from a failed read is never put in the prompt. — [cron/scheduler_prompt.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler_prompt.py)

**Cheap steps before the model**

- `no_agent=True`: the script is the whole job. Stdout is delivered verbatim, empty stdout is a silent success, and a non-zero exit or timeout sends an error alert ("a silently broken watchdog is the worst-case outcome"). No tokens are spent. — [cron/scheduler.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler.py)
- Pre-run `script`: runs each tick and its stdout is injected into the prompt. If the last stdout line is `{"wakeAgent": false}` the agent is skipped for that tick. — [cron/scheduler.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler.py); [Cron docs](https://hermesagent.com/docs/user-guide/features/cron)
- Monitor gate (`monitor_url` or `monitor_script`): the output is hashed each tick. Unchanged output skips the agent. Changed output wakes the agent with a diff in the prompt. The first tick always runs. A failing source is reported as an error, never treated as "changed". The tool description warns that output must be deterministic "or every tick looks changed". — [cron/scheduler.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler.py); [tools/cronjob_tools.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/tools/cronjob_tools.py)
- Scripts must live under `~/.hermes/scripts/`. Path escapes are rejected. Scripts do not inherit Hermes-managed provider secrets, and other credentials must be declared in `terminal.env_passthrough`. — [Cron docs](https://hermesagent.com/docs/user-guide/features/cron)

**"Nothing to report"**

- A final response of `[SILENT]` suppresses delivery, and the output is still saved locally. The matcher also accepts bracketless `SILENT`, `NO_REPLY` and `NO REPLY`, as the whole response or as its own first or last line, case-insensitive. A token in the middle of a sentence is delivered as content. The code comment cites issues #51438 and #46917 for models dropping the brackets. — [cron/scheduler.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler.py)
- The hint says `[SILENT]` "is a literal ASCII control token — never translate or rephrase it, whatever language the rest of your answer uses". — [cron/scheduler_prompt.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler_prompt.py)

**Delivery**

- Targets: `origin`, `local`, `all`, `inbox`, `bot-chat`, `room:<id>`, or `platform:chat_id:thread_id`, comma-combinable. `failure_deliver` routes failures separately. Output is wrapped in a header and footer unless `wrap_response` is off. — [tools/cronjob_tools.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/tools/cronjob_tools.py); [Cron docs](https://hermesagent.com/docs/user-guide/features/cron)
- Delivery is "a one-way message". `attach_to_session` exists as an option to write the result into the originating chat's history. — [tools/cronjob_tools.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/tools/cronjob_tools.py)

**Missed runs, overlap, retries, timeouts, recursion**

- The gateway ticks every 60 seconds (`TICKER_INTERVAL_SECONDS = 60`) under a file lock. — [cron/jobs.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/jobs.py)
- Catch-up: `cron.catch_up_missed` defaults to true. A missed slot runs once on return and a long outage collapses into one run. The grace window is half the job's period, clamped to between 120 seconds and 2 hours. One-shots get a 120-second grace. Per-job `catch_up` and `grace_minutes` (0 to 1440) override. — [Cron docs](https://hermesagent.com/docs/user-guide/features/cron); [cron/jobs.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/jobs.py)
- Overlap: an in-flight registry (`try_register_running_job`) stops a job starting while its previous run is live, and a sweep force-releases claims that outlive an allowance (minimum 30 minutes). — [cron/scheduler.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler.py)
- Timeouts: an inactivity watchdog (`HERMES_CRON_TIMEOUT`, default 600 seconds, 0 means unlimited) bounds a wedged agent run. Script timeout defaults to 3,600 seconds. — [tools/cronjob_tools.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/tools/cronjob_tools.py); [cron/scheduler.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler.py)
- Retries: transient unreachable-model failures re-run after 5, 15 and 30 minutes. Script jobs, monitor jobs and manual runs are excluded. — [Cron docs](https://hermesagent.com/docs/user-guide/features/cron)
- Failure alerts: `failure_streak` counts consecutive failures. `cron.failure_nudge_threshold` defaults to 3. Identical errors alert once and re-alert after `cron.failure_repeat_alert_hours` (default 6). `hermes cron incidents` lists them and `ack` silences one. — [Cron docs](https://hermesagent.com/docs/user-guide/features/cron)
- Recursion: the `cronjob` toolset is removed from cron-spawned agents by default. The code comment calls this "loop prevention, not a security boundary". `cron.allow_agent_scheduling: true` lifts only that. — [cron/scheduler.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler.py)
- A job with nothing to run (hand-edited, empty payload) is paused instead of waking the model on every fire. — [cron/scheduler.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler.py)

**Security for unattended runs**

- Two scanners. The strict one runs on the user-supplied prompt at create, at update and again at run time: regexes for "ignore previous instructions", "do not tell the user", "system prompt override", "disregard your rules", `cat` of `.env` or key files, `authorized_keys`, sudoers edits, `rm -rf /`, plus invisible Unicode and `curl`/`wget` commands that carry a secret variable. The loose one runs on the assembled prompt including skill bodies and keeps only the first four directive patterns. — [cron/prompt_scan.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/prompt_scan.py)
- The loose scanner exists because the strict one killed real jobs: a skill containing a security postmortem that mentioned `cat ~/.hermes/.env` "tripped `read_secrets` and silently killed all PR-scout jobs". — [cron/prompt_scan.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/prompt_scan.py)
- A blocked run is delivered to the user as "BLOCKED" with the pattern name and a remedy. — [cron/scheduler.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler.py)
- The cron agent is described in code as "non-interactive (auto-approve)". — [cron/scheduler.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler.py)
- If tool config cannot be read, the run fails instead of receiving every tool. A corrupt `config.yaml` makes agent jobs refuse to run so that auto-detection cannot bill an unchosen provider. — [Cron docs](https://hermesagent.com/docs/user-guide/features/cron); [cron/scheduler.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler.py)
- A per-job `base_url` must match the stored key's host, "so the key is never sent to an unintended host". — [Cron docs](https://hermesagent.com/docs/user-guide/features/cron)

**Webhooks (event triggers)**

- Routes are defined under `platforms.webhook.extra.routes` with `secret`, `events`, `signature` (generic, github, gitlab, linear), a `prompt` template with dot-notation payload fields, `skills`, `deliver`, `deliver_only` (send the rendered template with no agent run), plus `filters`, `script`, `toolsets`, `coalesce`, `cron_job`. — [Webhooks docs](https://hermesagent.com/docs/user-guide/messaging/webhooks)
- Webhook runs default to a restricted toolset (`web_search`, `web_extract`, `vision_analyze`, `clarify`) because payload text may be untrusted. A wider `toolsets` list can be set only by hand-editing config, so "agent-created subscriptions cannot grant themselves `terminal`". — [Webhooks docs](https://hermesagent.com/docs/user-guide/messaging/webhooks)
- Deliveries are deduplicated on what the signature covers (1-hour cache). Repeats return 200 with `status: duplicate`. Default rate limit is 30 requests per minute per route and bodies over 1 MB are rejected. A bad signature returns the same 404 as an unknown route. — [Webhooks docs](https://hermesagent.com/docs/user-guide/messaging/webhooks)
- A route `script` that prints `[SILENT]`, prints nothing, times out or exits non-zero causes the event to be ignored. — [Webhooks docs](https://hermesagent.com/docs/user-guide/messaging/webhooks)

**Token-saving measures**

- Cron agents skip the background skill and memory review ("~30K tok/event"). — [cron/scheduler.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler.py)
- The cron hint is kept byte-stable and the run-time line is placed after it so the prefix stays cacheable. — [cron/scheduler_prompt.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler_prompt.py)
- Token use per run is appended to `usage_audit.jsonl`. — [Cron docs](https://hermesagent.com/docs/user-guide/features/cron)

**Problems (from code comments, docs and the issue list)**

- Runtime-loaded skill content was not scanned, so a malicious skill could reach the auto-approving cron agent (#3968). — [cron/scheduler.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler.py)
- A GitHub allowlist in the exfiltration rule "kept leaking via shell expansion" (#74667), so no host is exempt now. — [cron/prompt_scan.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/prompt_scan.py)
- A per-job toolset list that named one MCP server received every enabled MCP server (#141468). — [cron/scheduler.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler.py)
- Gated runs opened the session database and never closed it (#96290). — [cron/scheduler.py (code)](https://github.com/NousResearch/hermes-agent/blob/main/cron/scheduler.py)
- Issue #122222 (closed 2026-09-28): "cron external worker cannot import dependencies on self-managed installs — every scheduled job fails before its ownership ack". — [Hermes issue list](https://github.com/NousResearch/hermes-agent/issues?q=is%3Aissue+cron+sort%3Acomments-desc)
- The docs warn that hand-editing `jobs.json` "can fail silently". The troubleshooting guide (read only as a search summary) lists: gateway not running, two gateway processes contending for the tick lock, timezone mismatch, and a `[SILENT]` inside a longer explanation suppressing output. — [Cron docs](https://hermesagent.com/docs/user-guide/features/cron); [Cron troubleshooting (via search summary)](https://hermes-agent.nousresearch.com/docs/guides/cron-troubleshooting)

### Inferences

- The docs page says both that cron runs cannot create cron jobs and that `cron.allow_agent_scheduling` lets them. The code resolves this: disabled by default, one config flag re-enables it.
- Regex prompt scanning has a real false-positive cost. Hermes had to split it into strict (user prompt) and loose (skills), and still ships a remedy table for refusals. The stronger protections in practice are structural: no `messaging` tool, no `cronjob` tool, agent cannot change the model, webhook routes get a minimal toolset.
- Three separate pre-model gates (no_agent, wakeAgent, monitor) overlap. One "script decides whether to wake the model and what data to pass" mechanism would cover all three.

### Gaps

- I could not read the last part of the "approvals in cron" behaviour in docs. "Auto-approve" comes from one code comment.
- No Reddit or Hacker News evidence found. GitHub issue search was limited to one page.
- `hermes-agent.nousresearch.com` redirected to `hermesagent.com` on 2026-12-12. I did not verify who operates the second host beyond the redirect.

---

## 2. nanobot (HKUDS)

### Takeaway

nanobot keeps the model's decisions to a minimum: a cron tool with exactly one of three schedule fields and a message, bound to the chat it was created in, and a single built-in heartbeat job that reads `HEARTBEAT.md`. "Nothing to report" is decided by a second, separate model call (a notification gate), not by a sentinel string.

### Cited Findings

**Schema and storage**

- `CronJob`: `id`, `name`, `enabled`, `schedule`, `payload`, `state`, `created_at_ms`, `updated_at_ms`, `delete_after_run`. `CronSchedule`: `kind` of `at`, `every` or `cron`, with `at_ms`, `every_ms`, `expr`, `tz`. `CronPayload`: `kind` of `agent_turn` or `system_event`, `message`, `session_key`, `origin_channel`, `origin_chat_id`, `origin_metadata`, plus legacy `deliver`/`channel`/`to`. `CronJobState`: `next_run_at_ms`, `last_run_at_ms`, `last_status` (ok, error, skipped), `last_error`, `run_history`. — [nanobot/cron/types.py (code)](https://github.com/HKUDS/nanobot/blob/main/nanobot/cron/types.py)
- No per-job model, tool list, run limit or delivery target field exists in the schema. — [nanobot/cron/types.py (code)](https://github.com/HKUDS/nanobot/blob/main/nanobot/cron/types.py)
- Run history is kept inside the job record, capped at 20 entries (`_MAX_RUN_HISTORY = 20`). The store is a JSON file written atomically. — [nanobot/cron/service.py (code)](https://github.com/HKUDS/nanobot/blob/main/nanobot/cron/service.py)

**Creation flow**

- The user asks in the chat where results should appear. Docs: "Always create an automation from the WebUI topic or chat channel where you want its replies to appear." — [docs/automations.md](https://github.com/HKUDS/nanobot/blob/main/docs/automations.md)
- The `cron` tool has actions add, list, remove, update, enable, disable, history. Add requires exactly one of `every_seconds`, `cron_expr` (with optional `tz`) or `at` (ISO datetime). `tz` is rejected without `cron_expr`. A past `at` is rejected. — [nanobot/agent/tools/cron.py (code)](https://github.com/HKUDS/nanobot/blob/main/nanobot/agent/tools/cron.py)
- A job cannot be created outside a chat session: "scheduled cron jobs must be created from a chat session". — [nanobot/agent/tools/cron.py (code)](https://github.com/HKUDS/nanobot/blob/main/nanobot/agent/tools/cron.py)
- One-shot `at` jobs set `delete_after_run`. — [nanobot/agent/tools/cron.py (code)](https://github.com/HKUDS/nanobot/blob/main/nanobot/agent/tools/cron.py)
- A WebUI "Automations" view lists, filters, runs, pauses, renames and deletes jobs, and can move a job to another chat ("Run and reply in"). — [docs/automations.md](https://github.com/HKUDS/nanobot/blob/main/docs/automations.md)

**What a fired run sees**

- The run executes in the bound chat's session. Docs on moving a job: "Future runs will use the new chat's history and reply there." — [docs/automations.md](https://github.com/HKUDS/nanobot/blob/main/docs/automations.md)
- No deterministic pre-check step exists for scheduled automations. The nearest thing is "local triggers": a script or CI job runs `nanobot trigger <id> "text"` (or pipes stdin) to wake the agent in a specific chat only when something happened. — [docs/automations.md](https://github.com/HKUDS/nanobot/blob/main/docs/automations.md)

**Heartbeat**

- The gateway registers a protected heartbeat cron job, enabled by default, every 1,800 seconds (`gateway.heartbeat.intervalS`). It checks `HEARTBEAT.md` in the workspace. — [docs/configuration.md](https://github.com/HKUDS/nanobot/blob/main/docs/configuration.md)
- "If `HEARTBEAT.md` has tasks under `## Active Tasks`, the agent executes them and sends only useful/actionable results to the most recently active chat target. If the file has no active tasks, or the result is routine with nothing useful to report, the heartbeat is skipped silently." — [docs/configuration.md](https://github.com/HKUDS/nanobot/blob/main/docs/configuration.md)
- The heartbeat shows up in the job list as `heartbeat` but cannot be removed with the tool: "system-managed cron jobs are protected; change their configuration instead". — [docs/configuration.md](https://github.com/HKUDS/nanobot/blob/main/docs/configuration.md); [nanobot/agent/tools/cron.py (code)](https://github.com/HKUDS/nanobot/blob/main/nanobot/agent/tools/cron.py)

**"Nothing to report"**

- A separate evaluator prompt acts as "a notification gate for a background agent". It receives the original task and the agent's response and must call an `evaluate_notification` tool. It suppresses routine status checks, "everything is normal" confirmations, empty responses, and responses containing "meta-reasoning about the task itself". It is told a user-scheduled reminder "should usually notify even when the response is brief". — [nanobot/templates/agent/evaluator.md (code)](https://github.com/HKUDS/nanobot/blob/main/nanobot/templates/agent/evaluator.md)
- The user can override the gate with `<workspace>/prompts/evaluator.md`. If the override drops the tool call, "no notification is sent". — [docs/configuration.md](https://github.com/HKUDS/nanobot/blob/main/docs/configuration.md)

**Missed runs, retries, recursion**

- "nanobot does **not** replay missed runs when it restarts. Recurring schedules simply wait for their next future run; one-time tasks in the past will not run automatically." — [docs/automations.md](https://github.com/HKUDS/nanobot/blob/main/docs/automations.md)
- Intervals drift: "intervals recalculate after a run finishes". Docs advise cron expressions for wall-clock times. — [docs/automations.md](https://github.com/HKUDS/nanobot/blob/main/docs/automations.md)
- Delivery retry is separate from the model run: an unreachable chat app is retried for up to one hour "without re-running the model". A send that times out mid-flight is not retried, to avoid duplicates. — [docs/automations.md](https://github.com/HKUDS/nanobot/blob/main/docs/automations.md)
- Local triggers queue durably and are delivered at least once, so "external scripts should tolerate duplicate messages". — [docs/automations.md](https://github.com/HKUDS/nanobot/blob/main/docs/automations.md)
- Recursion guard in code: an add from inside a cron turn returns "cannot schedule new jobs from within a cron job execution". — [nanobot/agent/tools/cron.py (code)](https://github.com/HKUDS/nanobot/blob/main/nanobot/agent/tools/cron.py)
- The timer sleeps until the next due job, capped at 5 minutes (`max_sleep_ms = 300_000`), and reloads the store between executions to pick up external edits. — [nanobot/cron/service.py (code)](https://github.com/HKUDS/nanobot/blob/main/nanobot/cron/service.py)

**Security**

- Local trigger IDs are explicitly not credentials: "nanobot does not host a public webhook. Have a trusted receiver verify the event and run the copied command on the gateway host." — [docs/automations.md](https://github.com/HKUDS/nanobot/blob/main/docs/automations.md)
- Moving a job to another chat is flagged as a privacy change: "members of the new chat will see future results, and moving a task does not isolate workspace files or shared memory". — [docs/automations.md](https://github.com/HKUDS/nanobot/blob/main/docs/automations.md)

**Third-party claims**

- A third-party walkthrough says an earlier heartbeat (release dated 2026-02-23) used a two-phase design in which a `_decide()` call asked the model, through a virtual tool call, whether `HEARTBEAT.md` had active tasks before running them. — [cnblogs walkthrough (third party)](https://www.cnblogs.com/rossiXYZ/p/19852143)

### Inferences

- Binding a job to a chat session removes the delivery-target decision completely. The price is that each run carries that chat's history (more tokens, and results depend on what else was said there).
- The evaluator costs one extra small model call per run but is more robust than a sentinel: there is no string for the model to mangle, and the gate can catch a model leaking its own reasoning about whether to speak.
- A constant named `_cron_defer_until_session_idle` in `nanobot/cron/session_turns.py` suggests a run waits while its chat is busy. I did not read the code that uses it.

### Gaps

- Exact store path of the jobs file not confirmed.
- No per-run timeout or overlap rule found in what I read.
- No user-reported problems found (issue search unavailable, web search returned only design write-ups).

---

## 3. NanoClaw (qwibitai/nanoclaw)

### Takeaway

NanoClaw changed design between versions. v1 had a small SQLite task table with a `context_mode` of `group` (resume the group's chat session) or `isolated` (fresh session). v2, current in December 2026, drops that choice: every task runs in its own per-task system session inside the agent's container, delivery must be an explicit `send_message` in the prompt, and a script gate plus a hard frequency limit control cost.

### Cited Findings

**v1 (historical, tag v1.2.0)**

- `ScheduledTask`: `id`, `group_folder`, `chat_jid`, `prompt`, `schedule_type` (`cron`, `interval`, `once`), `schedule_value`, `context_mode` (`group` or `isolated`), `next_run`, `last_run`, `last_result`, `status` (`active`, `paused`, `completed`), `created_at`. — [src/types.ts at v1.2.0 (code)](https://github.com/qwibitai/nanoclaw/blob/v1.2.0/src/types.ts)
- Context mode is one line: `task.context_mode === 'group' ? sessions[task.group_folder] : undefined`, so group mode resumes the group's existing session id and isolated mode starts with none. — [src/task-scheduler.ts at v1.2.0 (code)](https://github.com/qwibitai/nanoclaw/blob/v1.2.0/src/task-scheduler.ts)
- Tables `scheduled_tasks` and `task_run_logs` lived in `store/messages.db`. "The main channel can schedule tasks for any group and view all tasks", other groups only their own. Container timeout default was 30 minutes. The spec is now headed as historical: "None of these exist in v2." — [docs/SPEC.md](https://github.com/qwibitai/nanoclaw/blob/main/docs/SPEC.md)

**v2 schema and creation**

- A task is created with `ncl tasks create --group <id> --name ... --prompt ...` plus either `--recurrence "<cron>"` or `--process-after "<ISO time>"`, and optional `--script`. Inside an agent container `--group` is filled in automatically, so the agent creates tasks with the same CLI. — [docs/scheduled-tasks.md](https://github.com/qwibitai/nanoclaw/blob/main/docs/scheduled-tasks.md)
- Cron expressions use the installation timezone. There is no per-task timezone. — [docs/scheduled-tasks.md](https://github.com/qwibitai/nanoclaw/blob/main/docs/scheduled-tasks.md)
- The spec states "Scheduled task management lives in `ncl tasks`, not MCP." — [docs/SPEC.md](https://github.com/qwibitai/nanoclaw/blob/main/docs/SPEC.md)
- Management verbs: list, update, pause, resume, cancel (stop but keep history), delete (remove series and history), and `run` (queue one extra run now, works while paused, does not resume the schedule). — [docs/scheduled-tasks.md](https://github.com/qwibitai/nanoclaw/blob/main/docs/scheduled-tasks.md)

**What a fired run sees and how it delivers**

- "Each task belongs to an agent group and runs in its own system session, separate from normal chat sessions." — [docs/scheduled-tasks.md](https://github.com/qwibitai/nanoclaw/blob/main/docs/scheduled-tasks.md)
- "A scheduled task has no chat attached to it. If its result should reach a user, the prompt must tell the agent where to send it." The hosted docs add that the turn's final text is not delivered anywhere and is appended to the series run log. — [docs/scheduled-tasks.md](https://github.com/qwibitai/nanoclaw/blob/main/docs/scheduled-tasks.md); [docs.nanoclaw.dev scheduled tasks](https://docs.nanoclaw.dev/features/scheduled-tasks)
- The agent is asked to append a short work-log entry after each run. `ncl tasks get <id>` shows run counts, failures and recent log entries. — [docs/scheduled-tasks.md](https://github.com/qwibitai/nanoclaw/blob/main/docs/scheduled-tasks.md)

**Script gates and limits**

- A Bash script runs before the agent. Its last stdout line must be JSON: `{"wakeAgent": false}` completes the run without a model call, `{"wakeAgent": true, "data": {...}}` wakes the agent and adds `data` to the prompt. Limits: 30-second timeout, 1 MB output. — [docs/scheduled-tasks.md](https://github.com/qwibitai/nanoclaw/blob/main/docs/scheduled-tasks.md)
- Frequency limit: "An ungated recurring task that would fire more than four times in the next 24 hours is rejected. A task with a script gate is allowed to run more often because `wakeAgent: false` uses no model tokens." An explicit override flag exists (`--dangerously-override-recurrence-limit`). — [docs/scheduled-tasks.md](https://github.com/qwibitai/nanoclaw/blob/main/docs/scheduled-tasks.md); [docs.nanoclaw.dev scheduled tasks](https://docs.nanoclaw.dev/features/scheduled-tasks)
- Script failure handling: a timeout, non-zero exit, missing decision or invalid JSON is a failed run. Consecutive failures delay the next run by 2, 4, 8, 16, 32, then 60 minutes. "After eight consecutive failures, NanoClaw pauses the series and writes the reason to its run log." A valid `wakeAgent: false` counts as success. — [docs/scheduled-tasks.md](https://github.com/qwibitai/nanoclaw/blob/main/docs/scheduled-tasks.md)
- Secrets: "Avoid putting secrets directly in task scripts. Prefer runtime credential injection through the installed credential gateway". — [docs/scheduled-tasks.md](https://github.com/qwibitai/nanoclaw/blob/main/docs/scheduled-tasks.md)

**Scheduler**

- A host sweep runs every 60 seconds (`SWEEP_INTERVAL_MS = 60_000`), reconciles up to 8 sessions in parallel, and re-arms only after the tick's work has drained. — [src/host-sweep.ts (code)](https://github.com/qwibitai/nanoclaw/blob/main/src/host-sweep.ts)
- Timing is approximate. Overdue tasks are picked up on a later sweep because reconciliation looks for pending rows whose `process_after` is at or before now. — [docs.nanoclaw.dev scheduled tasks](https://docs.nanoclaw.dev/features/scheduled-tasks)

**Security**

- Tasks shipped in agent templates "are created paused so installing a template never starts background work without approval". — [docs/scheduled-tasks.md](https://github.com/qwibitai/nanoclaw/blob/main/docs/scheduled-tasks.md)
- The v1 to v2 migration skips paused tasks and tasks whose schedule or chat it cannot convert. — [README](https://github.com/qwibitai/nanoclaw/blob/main/README.md)

### Inferences

- Removing `context_mode` in v2 is itself a finding: the project that offered "group vs isolated" as a user choice took the choice away and made every task isolated.
- The four-per-day cap on ungated tasks is the only hard cost limit I found in any project that is tied to the absence of a cheap pre-check. It forces frequent jobs to have a deterministic gate.
- Requiring the prompt to name a destination makes silent runs the default (no send, no message), so no sentinel is needed. The cost is that a forgotten destination means a job that works and tells nobody.

### Gaps

- How v2 handles several missed occurrences after downtime (one run or many) is not documented.
- No agent-run timeout for tasks documented in v2.
- No user-reported issues found.

---

## 4. Letta (formerly MemGPT)

### Takeaway

"Heartbeat" in the MemGPT sense is not a scheduler: it was a per-tool flag asking the server to run another reasoning step, and it is deprecated in the v1 agent architecture. Real scheduling arrived with Letta Code as `letta cron`, with a clear four-way choice of which conversation a run lands in. Background memory work ("sleep-time", now presented as "Dreaming") is triggered by step counts or compaction, not by the clock.

### Cited Findings

**Scheduling (`letta cron`)**

- "Scheduled tasks send automated prompts to an agent once at a set time or on a recurring schedule." An agent can also create schedules itself when asked in chat. — [Letta scheduling docs](https://docs.letta.com/guides/agents/scheduling)
- CLI: `letta cron add --name ... --description ... --prompt ...` with one of `--cron "0 9 * * 1-5"`, `--every`, or `--at "10:00am"` / `--at "in 45m"`. Also `letta cron list`, `letta cron runs --id <taskId>`, `letta cron delete <taskId>`. — [Letta scheduling docs](https://docs.letta.com/guides/agents/scheduling)
- Conversation target: by default each run starts a new conversation. `--conversation default` sends runs to the main conversation, `--conversation <id>` to a specific thread, `--conversation self` binds to the current conversation. — [Letta scheduling docs](https://docs.letta.com/guides/agents/scheduling)
- Recurring `--cron` and `--every` expressions are evaluated in UTC. The troubleshooting list includes "Wrong recurring time: remember that expressions are UTC." — [Letta scheduling docs](https://docs.letta.com/guides/agents/scheduling)
- Storage and firing depend on where it runs. Cloud: stored in Letta Cloud, fired by a server-side timer always. Local: stored in `~/.letta/crons.json`, fires "only while a CLI or Desktop session is open". — [Letta scheduling docs](https://docs.letta.com/guides/agents/scheduling)
- `--computer <deviceId>` targets a connected machine. If it is offline when the task fires, the run fails with `TARGET_DEVICE_UNAVAILABLE` and does not fall back to the cloud sandbox. If cloud schedule creation fails, Letta Code "does not silently fall back to local storage". — [Letta scheduling docs](https://docs.letta.com/guides/agents/scheduling)
- Missed runs: a one-time local task "may have been marked missed if it was overdue by more than 5 minutes". — [Letta scheduling docs](https://docs.letta.com/guides/agents/scheduling)

**Sleep-time / Dreaming**

- "Dreaming uses background subagents to review recent conversations, consolidate useful lessons, and update memory without interrupting your active work." It is triggered after a set number of completed agent steps or when the context window is compacted, and is enabled with `/sleeptime` or "Dream settings". An "Agent reviews before applying" option has the agent revise proposed updates in a second background conversation and "uses more model tokens". — [Letta sleep-time docs](https://docs.letta.com/guides/agents/architectures/sleeptime)

**Heartbeats (legacy MemGPT sense, from search summaries of Letta docs)**

- In legacy agents every tool automatically received a `request_heartbeat` parameter, default false. When set, the server restarted the agent loop for another step. — [Heartbeats (legacy), via search summary](https://docs.letta.com/guides/agents/heartbeats)
- The v1 agent architecture removes it: "No more send_message tool; No more request_heartbeat parameter". The migration guide says loops in migrated agents often come from the agent trying to imitate heartbeats. — [Architecture migration guide, via search summary](https://docs.letta.com/guides/legacy/migration-guide)

### Inferences

- The `--conversation` flag is the cleanest statement of the "fresh vs main context" decision in the group: one flag, four values, with fresh as the default.
- UTC-only recurring schedules are a known mistake pattern. Letta lists it in its own troubleshooting.
- "No silent fallback" (cloud to local, device to sandbox) is a deliberate reliability rule worth copying: a scheduled job should fail loudly instead of quietly running somewhere with different files and credentials.

### Gaps

- When I fetched `docs.letta.com/guides/agents/heartbeats` directly on 2026-12-12 the page returned did not mention heartbeats, so the legacy description above rests on search-result summaries only.
- `docs-v1.letta.com` (the older sleep-time page with the frequency parameter) was not reachable from this session, so I could not confirm the parameter name or default for sleep-time frequency.
- No delivery, silence convention, tool restriction or recursion rule for `letta cron` is documented on the page I read.

---

## 5. Khoj

### Takeaway

Khoj automations are scheduled queries delivered by email. Two small model calls carry the design: one turns the user's sentence into `{crontime, query, subject}` when the automation is created, and one decides after each run whether the answer is worth sending.

### Cited Findings

**Schema and storage**

- An automation is an APScheduler job. Its metadata is a JSON string stored in the job's `name`: `query_to_run`, `scheduling_request` (the user's original sentence), `subject`, `crontime`, `conversation_id`. The job id is `automation_<user uuid>_<md5 of query and crontime>`. — [routers/helpers.py (code)](https://github.com/khoj-ai/khoj/blob/master/src/khoj/routers/helpers.py)
- The trigger is `CronTrigger.from_crontab(crontime, user_timezone)` with 60 seconds of jitter. An unknown timezone falls back to UTC with a warning. — [routers/helpers.py (code)](https://github.com/khoj-ai/khoj/blob/master/src/khoj/routers/helpers.py)
- "Khoj uses your local time zone for scheduling." — [Khoj automations docs](https://docs.khoj.dev/features/automations)
- No per-automation model, tool list or run limit exists. — [routers/helpers.py (code)](https://github.com/khoj-ai/khoj/blob/master/src/khoj/routers/helpers.py)

**Creation and schedule inference**

- From chat: `create_automation` calls `aschedule_query(q, chat_history, user)` which returns `crontime, query_to_run, subject`, then schedules the job. — [routers/helpers.py (code)](https://github.com/khoj-ai/khoj/blob/master/src/khoj/routers/helpers.py)
- The inference prompt: "Given a user query, infer the date, time to run the query at as a cronjob time string. Use an approximate time that makes sense, if it not unspecified. Also extract the search query to run at the scheduled time. Add any context required from the chat history to improve the query. Return a JSON object with the cronjob time, the search query to run and the task subject in it." — [processor/conversation/prompts.py (code)](https://github.com/khoj-ai/khoj/blob/master/src/khoj/processor/conversation/prompts.py)
- The few-shot examples show the rewrite: "Notify me when version 2.0.0 is released" becomes `crontime "0 10 * * *"` with query "/automated_task /research What is the latest released version of the Khoj python package?". "First sunday of every month" becomes `0 8 1-7 * 0`. — [processor/conversation/prompts.py (code)](https://github.com/khoj-ai/khoj/blob/master/src/khoj/processor/conversation/prompts.py)
- From the UI or API (`POST` automation): the caller supplies `q` and `crontime`, and optional `subject` and `timezone`. The subject is generated when missing. The docs provide a "Create Automation" link that pre-fills subject, query and cron time. — [routers/api_automation.py (code)](https://github.com/khoj-ai/khoj/blob/master/src/khoj/routers/api_automation.py); [Khoj automations docs](https://docs.khoj.dev/features/automations)
- Frequency floor: the API rejects any crontime whose minute field is not a plain number ("Minute level recurrence is unsupported"). The chat path instead replaces a non-numeric minute field with a random minute "to distribute request load". — [routers/api_automation.py (code)](https://github.com/khoj-ai/khoj/blob/master/src/khoj/routers/api_automation.py); [routers/helpers.py (code)](https://github.com/khoj-ai/khoj/blob/master/src/khoj/routers/helpers.py)

**What a fired run sees**

- `scheduled_chat` makes an authenticated HTTP POST to Khoj's own `/api/chat` with the stored query and the stored `conversation_id`, reusing the query parameters of the request that created the automation. — [routers/helpers.py (code)](https://github.com/khoj-ai/khoj/blob/master/src/khoj/routers/helpers.py)
- If the conversation no longer exists, the automation deletes itself. — [routers/helpers.py (code)](https://github.com/khoj-ai/khoj/blob/master/src/khoj/routers/helpers.py)
- There is no deterministic pre-check step. — [routers/helpers.py (code)](https://github.com/khoj-ai/khoj/blob/master/src/khoj/routers/helpers.py)

**"Nothing to report" and delivery**

- After the run, `should_notify(original_query, executed_query, ai_response)` asks a model for `{"reason", "decision": "Yes"|"No"}`. The prompt: "Notify the user only if the AI's response satisfies the user specified requirements." Example: the rain check returns "No" when the forecast is sunny. If the decision call fails, it falls back to notifying. — [routers/helpers.py (code)](https://github.com/khoj-ai/khoj/blob/master/src/khoj/routers/helpers.py); [processor/conversation/prompts.py (code)](https://github.com/khoj-ai/khoj/blob/master/src/khoj/processor/conversation/prompts.py)
- Delivery is email through Resend. Self-hosted users must configure Resend and authentication for emails to send. — [Khoj automations docs](https://docs.khoj.dev/features/automations)

**Overlap and duplicates**

- Jobs run under a process lock keyed by user and query id, with `max_instances=2` "to kill any previous instance with stale lock". — [routers/helpers.py (code)](https://github.com/khoj-ai/khoj/blob/master/src/khoj/routers/helpers.py)
- A run is skipped if the same job ran within the last 6 hours: "This helps avoid multithreading issues and rate limits." — [routers/helpers.py (code)](https://github.com/khoj-ai/khoj/blob/master/src/khoj/routers/helpers.py)

### Inferences

- Keeping `scheduling_request` (what the user said) next to `query_to_run` (what executes) is what makes the notify decision possible: "only if I need an umbrella" lives in the original sentence, not in the rewritten query.
- The 6-hour skip is a blunt duplicate guard. It silently caps every automation at about four runs a day and would drop a legitimate hourly job. It reads as a patch for a multi-worker double-fire bug.
- Calling its own chat endpoint over HTTP means a scheduled run gets the full normal chat pipeline with no reduced prompt and no tool restriction.

### Gaps

- Where APScheduler jobs persist (I expect a Django job store in Postgres) was not confirmed in this session.
- Missed-run behaviour after downtime not checked.
- No user-reported problems found. I did not verify Khoj's maintenance status in late 2026.

---

## 6. Other projects (brief)

### IronClaw (NEAR AI)

**Takeaway**: The clearest two-tier model: a "lightweight" routine is one bounded model call with named context files, a "full_job" routine is a multi-turn worker. Guardrails (cooldown, concurrency, dedup) and notification rules are first-class fields.

**Cited Findings** (all from the `staging` branch)

- `Routine`: `id`, `name`, `description`, `user_id`, `enabled`, `trigger`, `action`, `guardrails`, `notify`, `last_run_at`, `next_fire_at`, `run_count`, `consecutive_failures`, `state` (JSON). — [src/agent/routine.rs (code)](https://github.com/nearai/ironclaw/blob/staging/src/agent/routine.rs)
- `Trigger` variants: `Cron {schedule, timezone}`, `Event {channel, pattern}` (regex on incoming messages), `SystemEvent {source, event_type, filters}`, `Webhook {path, secret}`, `Manual`. — [src/agent/routine.rs (code)](https://github.com/nearai/ironclaw/blob/staging/src/agent/routine.rs)
- `RoutineAction::Lightweight {prompt, context_paths, max_tokens (default 4096), use_tools (default false), max_tool_rounds (default 3, hard cap 20)}`. With tools on, "Tools requiring approval are automatically filtered out." — [src/agent/routine.rs (code)](https://github.com/nearai/ironclaw/blob/staging/src/agent/routine.rs)
- `RoutineAction::FullJob {title, description, max_iterations}`. The default was raised from 10 to 25 because multi-step tool chains "stalled at the old cap", with the note "Worst-case LLM cost is 2.5x higher per run". — [src/agent/routine.rs (code)](https://github.com/nearai/ironclaw/blob/staging/src/agent/routine.rs)
- `RoutineGuardrails`: `cooldown` (default 300 seconds), `max_concurrent` (default 1), `dedup_window` (content-hash dedup for event triggers, default none). A global `max_concurrent_routines` skips a fire with a warning when reached. — [src/agent/routine.rs (code)](https://github.com/nearai/ironclaw/blob/staging/src/agent/routine.rs); [src/agent/routine_engine.rs (code)](https://github.com/nearai/ironclaw/blob/staging/src/agent/routine_engine.rs)
- `NotifyConfig`: `channel`, `user`, `on_attention`, `on_failure`, `on_success`. Run status is one of `Running`, `Ok`, `Attention`, `Failed`, and each `RoutineRun` records `trigger_type`, `result_summary`, `tokens_used`. — [src/agent/routine.rs (code)](https://github.com/nearai/ironclaw/blob/staging/src/agent/routine.rs)
- Silence: the lightweight prompt ends "If nothing needs attention, reply EXACTLY with: ROUTINE_OK". The check is an exact match after trimming, and tests assert "something ROUTINE_OK something" and "NOT_ROUTINE_OK" do not match. — [src/agent/routine_engine.rs (code)](https://github.com/nearai/ironclaw/blob/staging/src/agent/routine_engine.rs)
- The prompt also carries a "Previous State" section from the routine's stored state and tells the model to return the notification as plain text and not to use the `message` tool for primary delivery. — [src/agent/routine_engine.rs (code)](https://github.com/nearai/ironclaw/blob/staging/src/agent/routine_engine.rs)
- Routines carry a verification fingerprint over their config, with display statuses `Unverified`, `Failing`, `Attention`, `Active`, `Running`, `Disabled`. Editing resets verification. — [src/agent/routine.rs (code)](https://github.com/nearai/ironclaw/blob/staging/src/agent/routine.rs)
- The cron ticker uses `MissedTickBehavior::Skip`. — [src/agent/routine_engine.rs (code)](https://github.com/nearai/ironclaw/blob/staging/src/agent/routine_engine.rs)
- A separate heartbeat reads `HEARTBEAT.md` every 30 minutes by default, supports quiet hours with a timezone and a daily `fire_at`, disables itself after `max_failures`, and treats any response containing `HEARTBEAT_OK` as nothing to report. It guards against reasoning models returning empty content. — [src/agent/heartbeat.rs (code)](https://github.com/nearai/ironclaw/blob/staging/src/agent/heartbeat.rs)
- Creation: `ironclaw routine create --file routine.yaml`, plus list, enable, disable, fire, and an agent tool call. The cron ticker polls the database every 30 seconds by default. — [mintlify.wiki IronClaw routines (third party)](https://mintlify.wiki/nearai/ironclaw/advanced/routines)

**Inferences**: The heartbeat uses a substring match for its OK token and routines use an exact match. The exact match has tests naming the substring false positive, so the heartbeat looks like the older, looser code.

**Gaps**: `src/agent/routine.rs` returned 404 on the `main` branch, so the default branch may have moved this code. I read `staging` only. Storage backend (the third-party page says a database) not confirmed in code.

### ZeroClaw

**Cited Findings**

- `CronJob`: `id`, `expression`, `schedule` (`Cron`, `At`, `Every`), `command`, `prompt`, `name`, `job_type` (`Shell` or `Agent`), `session_target` (`Isolated` or `Main`), `model`, `agent_alias`, `enabled`, `delivery {mode, channel, to, thread_id, best_effort}`, `delete_after_run`, `allowed_tools`, `uses_memory` (default true, "set to `false` for stateless digest jobs"), `source` (`imperative` from CLI/API or `declarative` from config), `shell_output_format`, plus run-state fields. — [crates/zeroclaw-runtime/src/cron/types.rs (code)](https://github.com/zeroclaw-labs/zeroclaw/blob/master/crates/zeroclaw-runtime/src/cron/types.rs)
- An unknown `session_target` is rejected at user-input boundaries "instead of silently becoming isolated". — [crates/zeroclaw-runtime/src/cron/types.rs (code)](https://github.com/zeroclaw-labs/zeroclaw/blob/master/crates/zeroclaw-runtime/src/cron/types.rs)
- Each `CronRun` records three separate outcomes: `execution` (ok, error), `delivery` (not_required, delivered, failed, skipped), `persistence` (not_bound, persisted, failed), plus the initiating principal and executing agent. — [crates/zeroclaw-runtime/src/cron/types.rs (code)](https://github.com/zeroclaw-labs/zeroclaw/blob/master/crates/zeroclaw-runtime/src/cron/types.rs)
- Silence token is `NO_REPLY`. A kinded form `NO_REPLY[KIND]: ...` suppresses only the informational kind. Failure and refusal kinds are delivered, and a malformed token is delivered "rather than guess". — [crates/zeroclaw-runtime/src/cron/scheduler.rs (code)](https://github.com/zeroclaw-labs/zeroclaw/blob/master/crates/zeroclaw-runtime/src/cron/scheduler.rs)
- Jobs and runs are stored in SQLite at `<data_dir>/cron/jobs.db` (seen in the scheduler's tests). — [crates/zeroclaw-runtime/src/cron/scheduler.rs (code)](https://github.com/zeroclaw-labs/zeroclaw/blob/master/crates/zeroclaw-runtime/src/cron/scheduler.rs)
- Shell jobs have a 120-second timeout. Minimum poll is 5 seconds. The scheduler imports `claim_job`, `release_job`, `clear_stale_locks`, `all_overdue_jobs`, `skip_missed_run`. — [crates/zeroclaw-runtime/src/cron/scheduler.rs (code)](https://github.com/zeroclaw-labs/zeroclaw/blob/master/crates/zeroclaw-runtime/src/cron/scheduler.rs)
- Event-triggered work is a separate "SOP engine": "event-triggered Standard Operating Procedures (MQTT / webhook / cron / peripheral) with approval gates and resumable runs". — [ZeroClaw README](https://github.com/zeroclaw-labs/zeroclaw/blob/master/README.md)

**Gaps**: I did not read the SOP docs or the catch-up policy code.

### PicoClaw (Sipeed)

**Cited Findings**

- Same shape as nanobot's early schema: `CronJob {id, name, enabled, schedule {kind, atMs, everyMs, expr, tz}, payload {kind, message, command, channel, to}, state, deleteAfterRun}` in a versioned JSON store. — [pkg/cron/service.go (code)](https://github.com/sipeed/picoclaw/blob/main/pkg/cron/service.go)
- The tool takes `at_seconds` (relative one-shot), `every_seconds`, or `cron_expr`, plus an optional shell `command`. The description orders the model: "When user asks to be reminded or scheduled, you MUST call this tool." — [pkg/tools/cron.go (code)](https://github.com/sipeed/picoclaw/blob/main/pkg/tools/cron.go)
- Scheduling a shell command is restricted after a security advisory (GHSA-pv8c-p6jf-3fpp): it requires an internal channel, `tools.cron.allow_command`, and a `command_confirm` flag. Remote channels can only list, get and update jobs for their own chat. — [pkg/tools/cron.go (code)](https://github.com/sipeed/picoclaw/blob/main/pkg/tools/cron.go)
- Heartbeat: default 30 minutes, minimum 5. Reads `HEARTBEAT.md`, skips the model entirely when the file is empty or has no user tasks, replies to the last active channel, and treats `HEARTBEAT_OK` as silent. The template tells the agent to hand long tasks to an async `spawn` subagent and continue. — [pkg/heartbeat/service.go (code)](https://github.com/sipeed/picoclaw/blob/main/pkg/heartbeat/service.go)

### Agent Zero

**Cited Findings**

- Three task types: `scheduled` (five cron fields plus `timezone`), `planned` (a list of datetimes tracked as `todo`, `in_progress`, `done`), and `adhoc` (run on demand, carries a random `token` for external triggering). — [helpers/task_scheduler.py (code)](https://github.com/agent0ai/agent-zero/blob/main/helpers/task_scheduler.py)
- `BaseTask`: `uuid`, `context_id`, `state` (idle, running, disabled, error), `name`, `system_prompt`, prompt, `attachments`, `project_name`, `last_run`, `last_result`. A task is "dedicated" when `context_id == uuid` (its own chat that accumulates across runs); otherwise it runs in an existing chat. Stored in `usr/scheduler/tasks.json`. — [helpers/task_scheduler.py (code)](https://github.com/agent0ai/agent-zero/blob/main/helpers/task_scheduler.py)
- Creation by form (name, type, project, state, schedule, system prompt, user prompt, attachments) or by chat. The guide warns: "The task's prompt should ask for the dinners, not ask Agent Zero to create another task." and "Five asterisks means every minute." — [task-scheduler guide](https://github.com/agent0ai/agent-zero/blob/main/docs/guides/task-scheduler.md)
- Missed runs: "an enabled, idle task catches up once after startup. Several missed occurrences become one run ... Disabled or failed tasks do not catch up automatically, and a run interrupted by shutdown needs your attention." — [task-scheduler guide](https://github.com/agent0ai/agent-zero/blob/main/docs/guides/task-scheduler.md)
- Overlap: a task already in `running` state is not started again. — [helpers/task_scheduler.py (code)](https://github.com/agent0ai/agent-zero/blob/main/helpers/task_scheduler.py)
- No delivery: "Its results appear in Agent Zero; delivery to email or another app needs to be part of the request and configured." — [task-scheduler guide](https://github.com/agent0ai/agent-zero/blob/main/docs/guides/task-scheduler.md)

### goose

**Cited Findings**

- Scheduling attaches a cron expression to a recipe (a YAML file of instructions, extensions and parameters): `goose schedule add --schedule-id daily-report --cron "0 0 9 * * *" --recipe-source ./recipes/daily-report.yaml`. Other commands: `list`, `remove`, `sessions` (list sessions a schedule created), `run-now`, `cron-help`. The example cron has six fields (seconds first). — [goose CLI commands docs](https://github.com/block/goose/blob/main/documentation/docs/guides/goose-cli-commands.md)
- `add` "Copies the current version of the recipe to `~/.local/share/goose/scheduled_recipes`", so later edits to the source file do not change the scheduled job. — [goose CLI commands docs](https://github.com/block/goose/blob/main/documentation/docs/guides/goose-cli-commands.md)
- Third-party pages disagree on the metadata file name (`scheduler.json` vs `schedule.json`) and mention a `GOOSE_SCHEDULER_TYPE` of "legacy" or "temporal". Unverified. — [mintlify mirror of goose schedule CLI (third party)](https://www.mintlify.com/block/goose/api/cli/schedule)

**Gaps**: The scheduler source file was not at the paths I tried, so run context, missed runs and overlap are unverified. Each run appears to be a new session (the `sessions` command lists them).

### OpenHands

**Cited Findings**

- An automation "runs work on a schedule or when an event occurs" and can be "a single agent conversation, a script that never calls a model, or code that starts and coordinates several agent conversations". Triggers: schedule or event (webhook). Setup fields: name, prompt, trigger, model, repositories, plugins. — [OpenHands automations overview](https://docs.openhands.dev/openhands/usage/automations/overview)
- Creating by chat: the agent "drafts the automation and asks for confirmation before creating it". Each prompt run starts a new conversation that appears in the conversation list. No built-in delivery setting: prompts direct output elsewhere. — [OpenHands automations overview](https://docs.openhands.dev/openhands/usage/automations/overview)
- In the open-source Agent Canvas, scheduled runs happen only while the backend runs and event automations need a publicly reachable backend. On Cloud, every conversation an automation starts counts against conversation limits. — [OpenHands automations overview](https://docs.openhands.dev/openhands/usage/automations/overview)

### Leon and Open Interpreter

**Gaps**: A search of each project's README on 2026-12-12 for "schedul", "cron", "remind", "routine", "proactive" returned no matches ([Leon README](https://github.com/leon-ai/leon/blob/develop/README.md), [Open Interpreter README](https://github.com/openinterpreter/open-interpreter/blob/main/README.md)), and web search found nothing on scheduling for either. I found no evidence that either offers scheduled agent work. This is absence of evidence from a shallow check, not a confirmed absence.

### "OpenBot"

**Cited Findings**

- A PyPI package `openbot-ai` is described as "A lightweight personal AI assistant framework" and, per the search summary, is a renamed fork of nanobot. — [openbot-ai on PyPI (via search summary)](https://pypi.org/project/openbot-ai/)
- A project `openbotx` publishes a cron skill. — [openbotx cron skill listing (third party)](https://www.typingmind.com/skills/openbotx-cron)
- A directory site lists OpenClaw as the main open-source alternative to something called "OpenBot". — [openalternative.co (third party)](https://openalternative.co/alternatives/openbot)

**Inferences**: There is no prominent, distinct personal assistant called "OpenBot" with its own scheduler. The most plausible readings, in order: (1) a slip for OpenClaw itself, which went through the names Clawdbot and Moltbot and is out of scope here; (2) `openbot-ai`, in which case the nanobot section above describes its scheduling, since it is a fork; (3) `openbotx`. I recommend asking the user which they meant.

**Gaps**: The PyPI page did not load (client challenge), so the fork claim is from a search summary only.

---

## Comparison table

| Project                  | Storage                                    | Schedule kinds                                           | Timezone                          | Who picks delivery target                                   | Run context                                                             | Pre-model gate                                            | "Nothing to report"                                | Missed runs                                                         | Recursion guard                                                | Per-job model / tools                                             |
| ------------------------ | ------------------------------------------ | -------------------------------------------------------- | --------------------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------- |
| Hermes Agent             | `jobs.json` + output files + SQLite ledger | free-text string: interval, "in 30m", natural, cron, ISO | profile default, per-job IANA pin | defaults to chat of origin; many explicit targets           | fresh session, memory and persona on, project files only with `workdir` | script-only job; `wakeAgent:false`; change-hash monitor   | `[SILENT]` token (tolerant match)                  | run once within grace (half period, 2 min to 2 h); per-job override | `cronjob` toolset removed in cron runs by default; prompt hint | model user-only (agent cannot set); per-job toolsets              |
| nanobot                  | JSON file, history in record (20)          | `at`, `every`, `cron`                                    | default + `tz` for cron only      | none: bound to the chat of origin                           | the bound chat's session and history                                    | none (separate "local trigger" CLI for event-driven wake) | second model call: evaluator gate with tool        | not replayed                                                        | add refused inside a cron turn                                 | none                                                              |
| NanoClaw v2              | per-session message rows in SQLite         | cron recurrence or one-shot time                         | installation timezone only        | the prompt must name a destination                          | own per-task system session in container                                | Bash script, `wakeAgent` JSON, 30 s, 1 MB                 | default is silent: nothing sent unless agent sends | overdue rows picked up on next sweep                                | not documented                                                 | none documented                                                   |
| NanoClaw v1 (historical) | SQLite `scheduled_tasks`                   | `cron`, `interval`, `once`                               | one global                        | task's chat                                                 | `context_mode`: `group` or `isolated`                                   | none                                                      | agent may finish without sending                   | not covered                                                         | not covered                                                    | none                                                              |
| Letta (`letta cron`)     | Letta Cloud, or `~/.letta/crons.json`      | `--cron`, `--every`, `--at`                              | recurring is UTC only             | n/a (runs are conversations)                                | `--conversation` new (default), default, id, self                       | none                                                      | none documented                                    | local one-shot marked missed after 5 min                            | none documented                                                | none documented                                                   |
| Khoj                     | APScheduler job, metadata JSON in job name | cron only, minute must be fixed                          | user's timezone                   | always email                                                | stored conversation via own chat API                                    | none                                                      | second model call: `should_notify` Yes/No          | not checked                                                         | none (query rewritten once at creation)                        | none                                                              |
| IronClaw                 | database (third party)                     | cron, message-regex event, system event, webhook, manual | per-trigger                       | `notify` config with on_attention / on_failure / on_success | lightweight: one call + named files + prior state; or full job          | none, but lightweight tier is the cheap path              | `ROUTINE_OK` exact match                           | ticks skipped                                                       | cooldown 300 s, max_concurrent 1, global cap                   | token and round caps per routine; approval-needing tools filtered |
| ZeroClaw                 | SQLite `cron/jobs.db`                      | `Cron`, `At`, `Every`                                    | not checked                       | `delivery` config, `best_effort` flag                       | `session_target`: `Isolated` or `Main`; `uses_memory` flag              | job type `Shell` (no model)                               | `NO_REPLY`, kinded                                 | `skip_missed_run`, overdue query                                    | not checked                                                    | per-job `model`, `allowed_tools`                                  |
| PicoClaw                 | JSON file                                  | `at_seconds`, `every_seconds`, `cron_expr`               | `tz` field                        | chat of origin                                              | not checked                                                             | shell `command` job; heartbeat skips model if file empty  | `HEARTBEAT_OK`                                     | not checked                                                         | not checked                                                    | none                                                              |
| Agent Zero               | `usr/scheduler/tasks.json`                 | scheduled (cron), planned (date list), adhoc (token)     | per-task                          | none: results stay in a chat                                | dedicated chat (accumulates) or existing chat                           | none                                                      | none                                               | one catch-up run after startup if idle and enabled                  | doc warning only                                               | per-task system prompt; project                                   |
| goose                    | copied recipe files + schedule file        | cron (six-field example)                                 | not checked                       | none                                                        | new session per run from a recipe                                       | none                                                      | none                                               | not checked                                                         | not checked                                                    | defined by the recipe                                             |
| OpenHands                | service DB                                 | cron or webhook event                                    | not documented                    | none: prompt directs output                                 | new conversation per run                                                | action type "script that never calls a model"             | none                                               | not documented                                                      | agent asks for confirmation before creating                    | model field per automation                                        |

---

## Distinct design ideas found (with source project)

Creation and schema

1. One free-text `schedule` string that accepts intervals, "in 30m", natural phrases, cron and ISO, with the tool description telling the model never to compute absolute timestamps for relative reminders. (Hermes)
2. Exactly-one-of three schedule fields (`at`, `every_seconds`, `cron_expr`), rejected otherwise. (nanobot, PicoClaw)
3. A small model call that turns the user's sentence into `{crontime, query, subject}`, picks "an approximate time that makes sense" when none is given, and pulls needed context from chat history into the query. (Khoj)
4. Store the user's original request next to the rewritten prompt, and use it later to judge whether a result is worth sending. (Khoj)
5. Bind a job to the chat it was created in so the user never chooses a delivery target; move it later in a UI that warns who will now see results. (nanobot)
6. Three task types: recurring, a planned list of specific datetimes, and manual-only with an external trigger token. (Agent Zero)
7. Snapshot the recipe at scheduling time so later edits to the source do not change the job. (goose)
8. Agent cannot set or change the model of a job; model pins are user-only, to protect unattended spend. (Hermes)
9. Agent drafts the automation and asks for confirmation before creating it. (OpenHands)
10. Jobs can be created paused with a recorded reason; jobs shipped in templates always arrive paused. (Hermes, NanoClaw)
11. Tool text that tells the model to list and update existing jobs before creating near-duplicates. (Hermes)
12. `source: imperative | declarative` so jobs defined in config and jobs created at runtime are distinguishable and cleaned up separately. (ZeroClaw)

Run context 13. One flag for where a run lands: new conversation (default), main, a given thread, or the current one. (Letta) 14. `session_target: Isolated | Main` plus a `uses_memory` switch for stateless digest jobs; invalid values rejected, never defaulted. (ZeroClaw) 15. Two action tiers: "lightweight" (one bounded call, named context files, optional tools with a round cap) and "full job" (multi-turn worker with an iteration cap). (IronClaw) 16. Feed a job its own previous non-silent output (`continuity`) or another job's latest output (`context_from`), truncated, never including error text. (Hermes) 17. A per-routine `state` blob shown to the model as "Previous State". (IronClaw) 18. A dedicated chat per task that accumulates results across runs and is listed separately in the UI. (Agent Zero) 19. Fixed, byte-stable cron preamble with the fire time on a separate line after it, to keep the prompt prefix cacheable. (Hermes) 20. Skip background memory and skill review in scheduled runs to save roughly 30K tokens per event. (Hermes) 21. Load project context files only when the job declares a working directory. (Hermes)

Avoiding model calls and spam 22. Script gate whose last stdout line is `{"wakeAgent": false}` or `{"wakeAgent": true, "data": {...}}`. (NanoClaw, Hermes) 23. Script-only jobs: stdout delivered verbatim, empty stdout is silent, non-zero exit alerts. (Hermes) 24. Change-detecting monitor: hash a URL or script output each tick, wake the model only on change and pass the diff; a failing source is an error, never a change. (Hermes) 25. Refuse ungated recurring jobs that would fire more than four times in 24 hours; gated jobs may run more often. (NanoClaw) 26. Reject minute-level recurrence, or replace the minute with a random one to spread load. (Khoj) 27. Silence by sentinel token in the final response: `[SILENT]` (Hermes), `ROUTINE_OK` / `HEARTBEAT_OK` (IronClaw, PicoClaw), `NO_REPLY` (ZeroClaw). 28. Tolerant sentinel matching for dropped brackets and case, but only as the whole response or its own first or last line; tell the model the token must not be translated. (Hermes) 29. Exact-match sentinel with tests for substring false positives. (IronClaw) 30. Kinded sentinel where only the informational kind is suppressed and malformed tokens are delivered. (ZeroClaw) 31. Silence by a second model call acting as a notification gate, which can also catch the agent leaking its own reasoning about whether to notify. (nanobot, Khoj) 32. Silence by default: the final text goes only to a run log and the agent must send explicitly. (NanoClaw v2) 33. Notification rules as data: `on_attention`, `on_failure`, `on_success`. (IronClaw) 34. Skip the heartbeat model call when the checklist file is empty or has no active tasks. (nanobot, PicoClaw) 35. Quiet hours with timezone on the heartbeat. (IronClaw) 36. Separate failure delivery target from normal delivery. (Hermes)

Reliability 37. Missed runs collapse to one catch-up run inside a grace window sized from the job's period, with a per-job override. (Hermes, Agent Zero) 38. No replay of missed runs at all, documented plainly. (nanobot) 39. Retry delivery for up to an hour without re-running the model; do not retry a send that timed out mid-flight. (nanobot) 40. Record execution, delivery and persistence as three separate outcomes per run. (ZeroClaw) 41. Exponential backoff on consecutive failures (2, 4, 8, 16, 32, 60 minutes) and auto-pause after eight. (NanoClaw) 42. Failure streak counter with a nudge threshold, deduplicated repeat alerts on a cooldown, and an acknowledgeable incident list. (Hermes) 43. Cooldown, per-routine `max_concurrent` and a global concurrency cap; content-hash dedup window for event triggers. (IronClaw) 44. Never fall back silently to a different execution place (cloud to local, device to sandbox). (Letta) 45. Pause a job that has nothing to run instead of firing it forever. (Hermes) 46. Inactivity watchdog on the agent run, separate from a script timeout. (Hermes) 47. `run` that fires once now without touching the schedule and works while paused; `cancel` that stops a live run without touching the schedule. (NanoClaw, Hermes) 48. Token usage recorded per run. (Hermes, IronClaw)

Recursion and security 49. Remove the scheduling tool from scheduled runs by default, with one config flag to allow it. (Hermes) 50. Refuse `add` when the calling turn is itself a cron turn. (nanobot) 51. Prompt text telling the run that schedule words in its task are context, not a request to schedule. (Hermes); the same rule given to the user as documentation. (Agent Zero) 52. Remove interactive tools (`messaging`, `clarify`) from scheduled runs; final response is the delivery. (Hermes) 53. Filter out tools that would need approval instead of auto-approving them. (IronClaw) 54. Event-triggered runs get a minimal default toolset, and only a hand-edited config can widen it, so the agent cannot grant itself more. (Hermes webhooks) 55. Scan the job prompt for injection and exfiltration patterns at create, update and run time, with a looser scan for attached skill text, and deliver a "BLOCKED" notice with a remedy. (Hermes) 56. Scheduling shell commands needs an internal channel, a config switch and an explicit confirm flag. (PicoClaw) 57. Scripts confined to one directory and denied the assistant's own provider secrets unless passed through by name. (Hermes) 58. Verification fingerprint over a routine's config that resets when the routine is edited. (IronClaw) 59. Webhook hygiene: HMAC with timestamp, dedup on signed content, per-route rate limit, same 404 for bad signature and unknown route, narrow field templates instead of the raw payload. (Hermes) 60. Local trigger command instead of a public webhook; the trigger ID is not a credential. (nanobot)

Mistakes to avoid (each observed in a project)

- Recurring schedules in UTC only. (Letta)
- Substring match on the "OK" token. (IronClaw heartbeat)
- A blanket "skip if it ran in the last 6 hours" guard that silently caps frequency. (Khoj)
- Strict regex scanning applied to skill text, which killed legitimate jobs. (Hermes, since split)
- A per-job tool allowlist that quietly widened to every MCP server. (Hermes #141468)
- Hand-editable job file that fails silently when edited. (Hermes)
- No delivery at all, leaving it to the prompt, so a working job can tell nobody. (NanoClaw v2, Agent Zero, goose, OpenHands)
- Offering shared-vs-isolated context as a per-task user choice, then removing it. (NanoClaw v1 to v2)
- A scheduler that grows to hundreds of kilobytes across about twenty modules. (Hermes)
