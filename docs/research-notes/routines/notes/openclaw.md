# OpenClaw automation primitives (cron / Automations, heartbeat, hooks, webhooks, standing orders, event triggers), state as of December 2026

Reading notes for the writer:

- "Current docs" means docs.openclaw.ai fetched on 2026-12-12 (the `.md` source of each page). "Old docs" means the docs shipped inside the npm package at a pinned version (2026.3.8 and 2026.6.1), fetched from the jsDelivr mirror. Each finding says which.
- The single biggest fact: **the design changed during 2026.** Through mid-2026 OpenClaw had two schedulers (cron jobs + a separate heartbeat runner reading `HEARTBEAT.md`) plus a Tasks ledger and TaskFlow. By late 2026 heartbeat, `HEARTBEAT.md`, the Tasks ledger, TaskFlow and "inferred commitments" are all retired, and everything scheduled is one primitive called an **Automation** (the old cron job, renamed in v2026.8.1). `openclaw cron` remains as an alias of `openclaw automations`; `cron.*` config and RPC names are unchanged.
- GitHub issue bodies were read through the public web pages, not the API. Issue lists come from GitHub search; I read only the six issues summarised below in full, the rest are title-only.

## 1. Cron / Automations: job schema, storage, missed runs, retries, overlap, stagger

### Takeaway

A job is `schedule` + `payload` + `sessionTarget` + `delivery` + optional policies. The late-2026 model has five schedule kinds, four payload kinds and four session styles, stored in SQLite, with explicit and fairly conservative rules for catch-up, retry and replay (never replay anything that may already have had side effects). The early-2026 model was much smaller (3 schedules, 2 payloads, 2 session targets, a JSON file) and most of the added surface is there to fix a reported failure.

### Cited Findings

**Schema, current (late 2026)**

- Schedule kinds: `at` (one-shot, ISO 8601 or relative like `20m`), `every` (fixed interval), `cron` (5- or 6-field expression with optional `--tz`), `on-exit` (fire once when a watched command exits), `stream` (fire from batched stdout/stderr lines of a supervised long-lived command). — [Schedules, current docs](https://docs.openclaw.ai/automation/cron-jobs/schedules)
- Timezone rules: timestamps without a zone are UTC; cron expressions without `--tz` use the Gateway host timezone; `--tz` is invalid with `--every`. The chat tool accepts a local time plus IANA zone and stores a UTC instant; a time skipped by DST is rejected, an ambiguous fall-back time must be disambiguated. `activeHours` has its own timezone independent of the cron `--tz`. — [Schedules](https://docs.openclaw.ai/automation/cron-jobs/schedules), [Troubleshooting](https://docs.openclaw.ai/automation/cron-jobs/troubleshooting)
- Cron parsing uses croner; day-of-month and day-of-week both set means OR, not AND (`0 9 15 * 1` fires on every 15th and every Monday). The docs call this out as a gotcha. — [Schedules](https://docs.openclaw.ai/automation/cron-jobs/schedules)
- Payload kinds: system event (`--system-event`, an ordinary turn in the agent's main session), agent message (`--message`, `agentTurn`, a model-backed turn), command (`--command`, a shell process on the Gateway host, no model call), script (`--script`, headless code-mode JavaScript using the agent's tools, no conversational turn). — [Payloads](https://docs.openclaw.ai/automation/cron-jobs/payloads)
- Session styles (`--session`): `main` (agent's main session), `isolated` (dedicated `cron:<jobId>`, new transcript per run), `current` (child run of the creating conversation that reads a bounded tail of it), `session:<custom-id>` (persistent named session that accumulates history across runs). Default: agent-turn jobs created from a chat default to the creating conversation; CLI/API callers without a session key fall back to `isolated`; system events default to `main`. — [Payloads, Execution styles](https://docs.openclaw.ai/automation/cron-jobs/payloads)
- Per-job agent-turn overrides: `--model` (must be an allowed model or the run fails, no silent fallback), `--fallbacks`, `--thinking` (`off|minimal|low|medium|high|xhigh|adaptive|max|ultra`), `--light-context` (skip workspace bootstrap file injection), `--tools` allowlist (`toolsAllow`), `--timeout-seconds`, `--include-reasoning`, `--skip-if-scratch-empty`. — [Payloads](https://docs.openclaw.ai/automation/cron-jobs/payloads)
- Delivery modes: `announce` (send result to a chat and record it in that chat's transcript after confirmed delivery), `webhook` (POST the finished event to a URL, bearer `cron.webhookToken`, strict SSRF policy), `none`. Delivery is **required** unless `delivery.bestEffort: true`. `delivery.target: "owner"` resolves an owner DM; `channel: "last"` follows the last conversation. — [Delivery](https://docs.openclaw.ai/automation/cron-jobs/delivery), [Managing jobs](https://docs.openclaw.ai/automation/cron-jobs/managing-jobs)
- Monitoring policies added to absorb heartbeat: `activeHours {start,end,timezone}`, `idleOnly` (wait for agent-wide quiet), `payload.skipIfScratchEmpty`. — [Schedules](https://docs.openclaw.ai/automation/cron-jobs/schedules)
- Per-job state: **scratch** (private text, capped at 256 KiB, injected into the run context, revision compare-and-swap, written by the model with `scratch_set`), and for watchers a JSON `trigger.state` capped at 16 KB. The last meaningful recorded result is also fed into the next run's prompt. — [Payloads](https://docs.openclaw.ai/automation/cron-jobs/payloads), [Schedules](https://docs.openclaw.ai/automation/cron-jobs/schedules)
- Condition triggers: an `every`/`cron`/`stream` job can carry a headless `trigger.script` returning `{fire, message?, state?}`; the payload (and its model call) runs only on `fire: true`. Limits: minimum interval 30 s, 30 s wall-clock and 5 tool calls per evaluation, up to three evaluations at once, quiet evaluations create no run history. — [Schedules](https://docs.openclaw.ai/automation/cron-jobs/schedules)
- Dynamic cadence: `pacing.min`/`pacing.max` let a running job propose its own next check with `next_check` (`in: "30m"`), clamped to the bounds. The `/loop [interval] <prompt>` chat command creates a conversation-bound recurring job that self-paces between 1 minute and 1 hour when no interval is given. — [Schedules](https://docs.openclaw.ai/automation/cron-jobs/schedules)
- `deleteAfterRun`: one-shot `at` jobs auto-delete after successful completion (delivery confirmed, not requested, suppressed, or best-effort). A failed or unknown required delivery keeps the job, disabled, for inspection without replay. `--keep-after-run` opts out. — [How automations work](https://docs.openclaw.ai/automation/cron-jobs/how-it-works)
- `wakeMode` (`now` / `next-heartbeat`) survives as `--wake now` and a legacy `next-heartbeat` value that now attaches to "an eligible scheduled automation for the session" and errors if there is none. — [Heartbeat migration](https://docs.openclaw.ai/gateway/heartbeat), [Inbound webhooks](https://docs.openclaw.ai/automation/cron-jobs/webhooks)

**Schema, older (v2026.3.8), for contrast**

- `sessionTarget` was only `main` or `isolated` and had to match the payload: main required `payload.kind = "systemEvent"`, isolated required `"agentTurn"`. Main jobs were "routed through the heartbeat prompt"; `wakeMode: "now"` (default) triggered an immediate heartbeat, `"next-heartbeat"` waited for the next tick. `announce` was valid only for isolated jobs, and also posted a brief summary to the main session. — [cron-jobs.md, openclaw@2026.3.8](https://cdn.jsdelivr.net/npm/openclaw@2026.3.8/docs/automation/cron-jobs.md)
- Store: `~/.openclaw/cron/jobs.json` (Gateway-managed JSON), `cron.maxConcurrentRuns` default 1, `cron.retry` configurable. — [cron-jobs.md, openclaw@2026.3.8](https://cdn.jsdelivr.net/npm/openclaw@2026.3.8/docs/automation/cron-jobs.md)

**Storage, current**

- Job definitions, runtime state, run history and quarantined malformed jobs live in OpenClaw's shared SQLite state database; `cron.store` is retired; `jobs.json`, `jobs-state.json` and `runs/*.jsonl` are legacy inputs migrated by Doctor via release 2026.9.7. — [Managing jobs](https://docs.openclaw.ai/automation/cron-jobs/managing-jobs), [How automations work](https://docs.openclaw.ai/automation/cron-jobs/how-it-works)
- Retention: isolated run sessions pruned by `cron.sessionRetention` (default `24h`); terminal run history kept 7 days, capped at the newest 2000 rows per job. — [Managing jobs](https://docs.openclaw.ai/automation/cron-jobs/managing-jobs)
- The scheduler runs inside the Gateway process; the Gateway must be running for schedules to fire. — [How automations work](https://docs.openclaw.ai/automation/cron-jobs/how-it-works)

**Missed runs and restarts**

- On startup, overdue jobs that need agent execution are **rescheduled, not replayed immediately**, to keep model/tool execution out of scheduler startup. — [How automations work](https://docs.openclaw.ai/automation/cron-jobs/how-it-works)
- Default is catch-up; `cron.skipMissedJobs: true` makes recurring jobs skip slots missed while offline ("avoiding stale reminders and unnecessary model calls at the cost of dropping missed work"); one-shots always catch up. — [Managing jobs](https://docs.openclaw.ai/automation/cron-jobs/managing-jobs)
- Lateness limit: there is a "three-hour late-start limit" for delivery; quiet hours do not count toward it. — [Managing jobs](https://docs.openclaw.ai/automation/cron-jobs/managing-jobs)
- Restart recovery: a recorded terminal result is restored without re-running payload or delivery. An active run with no terminal result becomes "interrupted, delivery Unknown". Only an enabled, unchanged, time-scheduled **agent-turn** job interrupted before delivery gets one fresh retry, and the retry prompt asks the agent to reconcile prior work; "arbitrary interrupted tool effects are not guaranteed exactly once". Command/script payloads, event schedules and anything with possible prior delivery are never auto-replayed. — [How automations work, Run reconciliation](https://docs.openclaw.ai/automation/cron-jobs/how-it-works)
- A main-session system event interrupted by a restart "records one interrupted failure; it does not report success or replay the reminder". — [How automations work](https://docs.openclaw.ai/automation/cron-jobs/how-it-works)

**Retries and backoff**

- One-shot: transient errors (rate limit, overload, network, timeout, server error) retry up to three times after 30 s, 60 s and 5 min; permanent errors (cancellation, revoked auth, invalid config, missing target) do not retry; then the job ends and the owner is notified. — [Managing jobs, Retry behavior](https://docs.openclaw.ai/automation/cron-jobs/managing-jobs)
- Recurring: consecutive execution errors back off 30 s, 60 s, 5 m, 15 m, 60 m; reset on next success. — [Managing jobs](https://docs.openclaw.ai/automation/cron-jobs/managing-jobs)
- "A failed run never turns a job off." Only three schedule-computation errors auto-disable a job (`state.autoDisabled.reason = "schedule-errors"`). Older releases auto-disabled on `consecutive-failures`. — [Delivery](https://docs.openclaw.ai/automation/cron-jobs/delivery)
- A job deferred before execution retries after 30 s, doubling to 5 min; the UI warns after five deferred attempts. — [How automations work](https://docs.openclaw.ai/automation/cron-jobs/how-it-works)

**Overlap, concurrency, timeouts**

- Up to eight jobs run at once, growing to 16 when at least 1 GiB of memory is free. (v2026.3.8 default was `maxConcurrentRuns: 1`.) — [How automations work](https://docs.openclaw.ai/automation/cron-jobs/how-it-works); [cron-jobs.md, openclaw@2026.3.8](https://cdn.jsdelivr.net/npm/openclaw@2026.3.8/docs/automation/cron-jobs.md)
- A job targeting `session:<key>` waits for that conversation to be idle, holding no run slot. Custom-session turns enter the session's ordinary turn queue. — [How automations work](https://docs.openclaw.ai/automation/cron-jobs/how-it-works)
- Stream sources keep only one payload fire and one bounded pending batch per job; extra lines coalesce. Failed stream payloads are not retried "because repeating them may duplicate their effects". — [Schedules](https://docs.openclaw.ai/automation/cron-jobs/schedules)
- Runtime budget: isolated agent-turn jobs have a 60-minute scheduler watchdog, command jobs 10 minutes, script payloads 5 minutes (cap 15), unless `--timeout-seconds` is set. — [How automations work](https://docs.openclaw.ai/automation/cron-jobs/how-it-works), [Payloads](https://docs.openclaw.ai/automation/cron-jobs/payloads)
- A provider rate limit pauses extra slots for that provider rather than failing jobs. — [How automations work](https://docs.openclaw.ai/automation/cron-jobs/how-it-works)

**Stagger / jitter**

- Recurring top-of-hour expressions (minute `0`, wildcard hour) are automatically staggered by up to 5 minutes; `--exact` disables it, `--stagger 30s` sets an explicit window. In v2026.3.8 this was described as "a deterministic per-job offset in a 0-5 minute window" (`schedule.staggerMs`). — [Schedules](https://docs.openclaw.ai/automation/cron-jobs/schedules); [cron-vs-heartbeat.md, openclaw@2026.3.8](https://cdn.jsdelivr.net/npm/openclaw@2026.3.8/docs/automation/cron-vs-heartbeat.md)

**Run history model**

- Three separate facts per run: execution `status` (`ok|error|skipped`), whole-run `completionStatus` (`succeeded|failed|unknown`), and delivery status (Delivered / Not delivered / Unknown, plus `deliverySuppressionReason` of `empty|silent|heartbeat|channel_transform`). A run can be `ok` with completion `failed` if required delivery failed; that does not count toward the error streak or backoff. — [Managing jobs](https://docs.openclaw.ai/automation/cron-jobs/managing-jobs), [Troubleshooting](https://docs.openclaw.ai/automation/cron-jobs/troubleshooting)
- The agent can also record a structured outcome with `record_result`: `no_change`, `progress`, `done`, `blocked`, `needs_attention` (summary 1 to 2000 chars). `blocked`/`needs_attention` stay pinned in the UI until cleared. — [Payloads](https://docs.openclaw.ai/automation/cron-jobs/payloads)

### Inferences

- The growth from "main+systemEvent / isolated+agentTurn" to four payloads and four session styles tracks two pressures: cost (command, script and condition triggers exist so quiet ticks spend no tokens) and context (the `current` and `session:<id>` styles exist because isolated runs knew nothing and main-session runs polluted the chat).
- The replay rules encode one principle a designer can lift directly: retry automatically only when you can prove nothing was delivered and the payload is a model turn that can be told to reconcile; otherwise mark "unknown" and make a human decide.
- Separating "ran", "delivered" and "completed" looks like the fix for a whole class of "it says OK but I got nothing" reports.

### Gaps

- I did not read `src/cron` source, so the exact stored column or JSON field names of the current schema (beyond those the docs name) are unverified.
- The current value of the delivery lateness limit is stated only as "three-hour late-start limit"; I did not find where it is configured.

## 2. Heartbeat: how it worked, and what replaced it

### Takeaway

Heartbeat was a second, config-driven scheduler: a full agent turn in the main session every 30 minutes that read `HEARTBEAT.md` and replied `HEARTBEAT_OK` when nothing needed attention. It was retired during the second half of 2026 and converted into an ordinary disabled-by-default automation called "Proactive check"; the runtime no longer reads `HEARTBEAT.md`.

### Cited Findings

**Design as of v2026.6.1 (old docs, superseded)**

- Default interval `30m`, or `1h` when Anthropic OAuth/token auth was detected; `0m` disabled it. Config lived at `agents.defaults.heartbeat` and per-agent `agents.list[].heartbeat`. — [heartbeat.md, openclaw@2026.6.1](https://cdn.jsdelivr.net/npm/openclaw@2026.6.1/docs/gateway/heartbeat.md)
- Default prompt, sent verbatim as the user message: "Read HEARTBEAT.md if it exists (workspace context). Follow it strictly. Do not infer or repeat old tasks from prior chats. If nothing needs attention, reply HEARTBEAT_OK." — [heartbeat.md, openclaw@2026.6.1](https://cdn.jsdelivr.net/npm/openclaw@2026.6.1/docs/gateway/heartbeat.md)
- Suppression contract: `HEARTBEAT_OK` at the start or end of the reply is stripped and the reply dropped if the remainder is at most `ackMaxChars` (default 300). A structured alternative existed: the `heartbeat_respond` tool with `notify: false|true`. — [heartbeat.md, openclaw@2026.6.1](https://cdn.jsdelivr.net/npm/openclaw@2026.6.1/docs/gateway/heartbeat.md)
- Fields: `every`, `model`, `prompt`, `target` (`none` default, `last`, or a channel id), `to`, `accountId`, `directPolicy`, `activeHours {start,end,timezone}`, `lightContext` (keep only `HEARTBEAT.md` from bootstrap files), `isolatedSession` (fresh session each run), `skipWhenBusy`, `session`, `includeReasoning`, `ackMaxChars`, `suppressToolErrorWarnings`, `timeoutSeconds` (default min(every, 600 s)). Plus per-channel visibility flags `showOk`, `showAlerts`, `useIndicator`. — [heartbeat.md, openclaw@2026.6.1](https://cdn.jsdelivr.net/npm/openclaw@2026.6.1/docs/gateway/heartbeat.md)
- Skips that avoided a model call: `HEARTBEAT.md` present but effectively empty (`reason=empty-heartbeat-file`; a missing file still ran); no `tasks:` entries due (`reason=no-tasks-due`); all three visibility flags off (`reason=alerts-disabled`); outside active hours; main queue or cron lane busy. — [heartbeat.md, openclaw@2026.6.1](https://cdn.jsdelivr.net/npm/openclaw@2026.6.1/docs/gateway/heartbeat.md)
- `HEARTBEAT.md` could hold a `tasks:` block (name, interval, prompt per task); only due tasks were put in the prompt, with last-run times in session state `heartbeatTaskState`. This was a mini-scheduler inside a Markdown file. — [heartbeat.md, openclaw@2026.6.1](https://cdn.jsdelivr.net/npm/openclaw@2026.6.1/docs/gateway/heartbeat.md)
- Heartbeat replies did not keep the session alive for idle/daily reset purposes, and the UI hid heartbeat prompts and OK-only acks while the transcript kept them. — [heartbeat.md, openclaw@2026.6.1](https://cdn.jsdelivr.net/npm/openclaw@2026.6.1/docs/gateway/heartbeat.md)

**Heartbeat vs cron guidance (v2026.3.8, superseded)**

- Heartbeat was recommended for "check inbox every 30 min", calendar monitoring and background health checks, on the argument that one batched, context-aware turn is cheaper than five isolated cron jobs. Cron was recommended for exact times, isolation, a different model, one-shot reminders and noisy tasks. — [cron-vs-heartbeat.md, openclaw@2026.3.8](https://cdn.jsdelivr.net/npm/openclaw@2026.3.8/docs/automation/cron-vs-heartbeat.md)
- Stated cost profile: heartbeat "one turn every N minutes; scales with HEARTBEAT.md size"; cron (main) "adds event to next heartbeat"; cron (isolated) "full agent turn per job; can use cheaper model". — [cron-vs-heartbeat.md, openclaw@2026.3.8](https://cdn.jsdelivr.net/npm/openclaw@2026.3.8/docs/automation/cron-vs-heartbeat.md)
- By v2026.6.1 that page was already a redirect stub to `/automation`. — [cron-vs-heartbeat.md, openclaw@2026.6.1](https://cdn.jsdelivr.net/npm/openclaw@2026.6.1/docs/automation/cron-vs-heartbeat.md)

**Current state (late 2026)**

- The current decision table recommends Automations for every row that used to say Heartbeat, including "Check inbox every 30 min" and "Monitor calendar". "Recurring reports, reminders, and ambient checks are ordinary automation jobs. Each job owns its schedule, context, delivery policy, and history." — [Automation overview](https://docs.openclaw.ai/automation)
- `openclaw doctor --fix` converts each heartbeat monitor, each `heartbeat-task:*` job and supported `HEARTBEAT.md` content into editable `agentTurn` jobs, archives the file under `backups/heartbeat-migration/`, and removes `agents.defaults.heartbeat` and the channel visibility config. "Runtime does not parse `tasks:` blocks or read `HEARTBEAT.md`." — [Heartbeat migration](https://docs.openclaw.ai/gateway/heartbeat)
- Fresh setup creates one **Proactive check** job for the owner agent and **leaves it disabled**. When enabled it runs every 30 minutes, uses the main conversation, waits for idle, delivers to the owner DM and skips an explicitly empty scratch checklist. Deleting it is permanent (a provisioning receipt survives). — [Heartbeat migration, First setup](https://docs.openclaw.ai/gateway/heartbeat)
- Behaviour lost in migration, per Doctor's own note: "Heartbeat-specific duplicate suppression and no-route skipping were removed: repeated updates can be delivered, and a missing route no longer skips the run before execution." — [Heartbeat migration](https://docs.openclaw.ai/gateway/heartbeat)
- Quiet results now use `NO_REPLY` (exact uppercase final) or `record_result` with `no_change`; a completed check returning `NO_REPLY` "does not need an extra final-answer model request". — [Heartbeat migration](https://docs.openclaw.ai/gateway/heartbeat), [Troubleshooting](https://docs.openclaw.ai/automation/cron-jobs/troubleshooting)
- Follow-ups that used to ride on heartbeat (background command finished, task blocked, restart completed) now use ordinary session execution and "do not require a periodic monitor or an enabled cron scheduler". — [Heartbeat migration](https://docs.openclaw.ai/gateway/heartbeat)
- Timeline evidence: v2026.8.1 release notes list "Move heartbeat cadence into system-owned cron monitors" (#112585), "Move heartbeat checklists into database-backed cron scratch" (#112967), "Convert heartbeat tasks into independent cron jobs" (#113165), "unify heartbeat automations under cron ownership" (#129862). By 2026.11.5 the config key `agents.defaults.heartbeat` is refused as unrecognised. — [v2026.8.1 release notes](https://docs.openclaw.ai/releases/2026.8.1/automations-and-scheduling); [issue #200224](https://github.com/openclaw/openclaw/issues/200224)

### Inferences

- Heartbeat's original selling point (one batched context-aware turn is cheaper than N jobs) was reversed by experience: the batched turn carried the whole main session, so it was the most expensive turn, not the cheapest. The replacement gives each check its own job with its own history and makes "do nothing" cheap by other means (scratch-empty skip, condition scripts, `NO_REPLY`).
- Shipping the proactive check **disabled** is a clear retreat from "ambient agent on by default".
- `HEARTBEAT.md` with a `tasks:` block was a scheduler hidden in a prompt file. Its replacement by database rows plus "scratch is not a scheduler" is an explicit lesson about not letting free text carry schedule semantics.

### Gaps

- No maintainer-written rationale (blog post, RFC, ADR) for retiring heartbeat was found; the reasons above are inferred from docs wording and release notes.
- The exact release in which the heartbeat runner was fully removed is not pinned down (between 2026.8.1 and 2026.11.5).

## 3. How a user creates an automation, and the friction

### Takeaway

There are four entry points (chat, CLI, Control UI, config/API). The late-2026 design pushes hard toward "do the work once in chat, then promote it", with a plain-language confirmation and an immediate real test run, because the flag-heavy CLI and the number of decisions were the friction.

### Cited Findings

- Chat: the agent has an `automations` tool (`add`, `update`, `list`, `get`, `run`, `remove`, `runs`, plus self-scoped `scratch_get`, `scratch_set`, `record_result`, `next_check`). — [Payloads](https://docs.openclaw.ai/automation/cron-jobs/payloads), [Managing jobs](https://docs.openclaw.ai/automation/cron-jobs/managing-jobs)
- Promotion flow: "Most automations should start as work the agent already did." When the user asks for substantially the same job several times, the agent offers to schedule it. There is "no repetition-detection engine"; it is prompt guidance, and the agent first calls `list` to avoid duplicating an existing job. — [How automations work](https://docs.openclaw.ai/automation/cron-jobs/how-it-works)
- The confirmation restates schedule and task in plain words ("Every weekday at 07:00 Europe/Vienna, I summarize overnight updates and post them here.") and the docs say: "Confirm that sentence, not a cron expression." — [How automations work](https://docs.openclaw.ai/automation/cron-jobs/how-it-works)
- On confirmation the agent (1) creates the job with delivery defaulting to the conversation where the user asked, (2) immediately force-runs it once as a visible test, (3) removes the job and says so if the test fails. — [How automations work](https://docs.openclaw.ai/automation/cron-jobs/how-it-works)
- Jobs are created **enabled**, deliberately: "A job left disabled waiting for a confirmation that never arrives is invisible to every guard, hidden from the default `automations list`, and will never fire or explain itself, a silent non-outcome, which is a worse failure than a job that runs and visibly complains." — [How automations work](https://docs.openclaw.ai/automation/cron-jobs/how-it-works)
- Chat shortcuts: `/loop [interval] <prompt>`, `/loop status`, `/loop stop [name]`. — [Schedules](https://docs.openclaw.ai/automation/cron-jobs/schedules)
- CLI: `openclaw automations add|create` with a positional schedule and prompt (`openclaw automations create "0 7 * * *" "Summarize overnight updates." --name ... --tz ... --session isolated --announce --channel slack --to "channel:C123"`). A typical recurring job needs decisions on: schedule kind, timezone, payload kind, session style, delivery mode, channel, recipient, and optionally model, thinking, tools, timeout, active hours, failure alerts. — [Managing jobs](https://docs.openclaw.ai/automation/cron-jobs/managing-jobs)
- Control UI: v2026.8.1 redesigned scheduled tasks as an "Automations workspace" with Quick Create, starter automations (shown only for empty inventories), clone, run-now, and native iOS/Android management. "The Control UI is the fullest place to search, filter, create, clone, inspect, edit, run, pause, and remove automations." — [v2026.8.1 release notes](https://docs.openclaw.ai/releases/2026.8.1/automations-and-scheduling)
- A card appears in the chat as soon as an agent-created automation is saved, with a link and an on/off switch. — [Managing jobs](https://docs.openclaw.ai/automation/cron-jobs/managing-jobs)
- Friction documented by the project itself: an automation created in chat must use the agent you are talking to; deleting a conversation does not delete its automations; archiving a session silently disables jobs bound to it and restoring does not re-enable them; disabled jobs are hidden from the default list. — [Troubleshooting](https://docs.openclaw.ai/automation/cron-jobs/troubleshooting), [Managing jobs](https://docs.openclaw.ai/automation/cron-jobs/managing-jobs)
- Permission friction: who may create or edit depends on `operator.admin` / `operator.cron` / `operator.write`, channel owner lists and per-job captured tool authority; jobs can end up in a `reauthorizationRequired` state after edits from a different surface. — [Managing jobs](https://docs.openclaw.ai/automation/cron-jobs/managing-jobs), [Payloads](https://docs.openclaw.ai/automation/cron-jobs/payloads)
- Open user request: recurring jobs cannot end. There is no `--until` or `--max-runs` and no cumulative run counter; users report agents creating open-ended jobs for "remind me five times" requests. Open since 2026-08-26, labelled needs-product-decision by the triage bot, no human maintainer decision. — [issue #130247](https://github.com/openclaw/openclaw/issues/130247)
- Older (v2026.6.1) friction: heartbeat was configured only by editing JSON5 config plus a Markdown file, with five levels of precedence for visibility flags (account, channel, channel defaults, built-in). — [heartbeat.md, openclaw@2026.6.1](https://cdn.jsdelivr.net/npm/openclaw@2026.6.1/docs/gateway/heartbeat.md)

### Inferences

- The "promote a run you already read" pattern removes the two hardest decisions for a non-technical user (what the output looks like, where it goes) by copying them from the conversation. Step count for the user falls to: ask, confirm one sentence, read the test result.
- "Created enabled plus immediate test run, auto-removed on failure" is a compact alternative to a draft/approval state.
- The permission and provenance text in the docs is very long, which suggests that letting a scheduled job inherit "whoever created it" authority was a major source of later complexity.

### Gaps

- No usability data (how often users create automations by chat versus UI versus CLI) was found.
- I did not open the Control UI, so the exact number of fields in Quick Create is unknown.

## 4. Token economics

### Takeaway

A scheduled model turn costs the full prompt: system prompt, tool schemas, bootstrap files, and, for main-session runs, the whole conversation history. The docs' own figure is about 100K tokens per main-session heartbeat versus 2 to 5K isolated. Mitigations were added one flag at a time and by late 2026 the guidance is structural: do not call the model when a script can decide.

### Cited Findings

**What is loaded**

- Workspace bootstrap files injected into every session: `AGENTS.md`, `SOUL.md`, `IDENTITY.md`, `USER.md`, `BOOTSTRAP.md`, `MEMORY.md`. Each file is capped by `agents.defaults.bootstrapMaxChars` (default 20000); there is also a total cap `bootstrapTotalMaxChars`. — [Standing orders](https://docs.openclaw.ai/automation/standing-orders), [Token use](https://docs.openclaw.ai/reference/token-use)
- Isolated run: new transcript per run, no conversation history, but safe preferences carried over. `current` run: a bounded tail of the creating conversation. `session:<id>`: full accumulated history of that named session. Main: the main session's existing context. — [Payloads](https://docs.openclaw.ai/automation/cron-jobs/payloads)
- `--light-context` skips workspace bootstrap file injection. `--tools` caps the tool surface. Scratch (up to 256 KiB) and the last recorded result are added to the job's run context. — [Payloads](https://docs.openclaw.ai/automation/cron-jobs/payloads)

**Documented numbers and advice**

- "Heartbeats run full agent turns. Shorter intervals burn more tokens." `isolatedSession: true` avoids sending full conversation history, "~100K tokens down to ~2-5K per run". Other listed levers: `lightContext: true`, a cheaper `model` (example `ollama/llama3.2:1b`), a small `HEARTBEAT.md`, `target: "none"`. — [heartbeat.md, openclaw@2026.6.1](https://cdn.jsdelivr.net/npm/openclaw@2026.6.1/docs/gateway/heartbeat.md)
- Cache alignment: "Heartbeat can keep the cache warm across idle gaps. If your model cache TTL is 1h, setting the heartbeat interval just under that (e.g., 55m) can avoid re-caching the full prompt." The current page adds the caveats that an isolated job does not warm another conversation's history and "every turn costs tokens; compare total usage rather than assuming a cache hit." — [Token use](https://docs.openclaw.ai/reference/token-use)
- The 1h default interval for Anthropic OAuth/token auth (versus 30m otherwise) is in the old heartbeat defaults. — [heartbeat.md, openclaw@2026.6.1](https://cdn.jsdelivr.net/npm/openclaw@2026.6.1/docs/gateway/heartbeat.md)
- Current authoring rule: "If a machine can tell whether anything changed (an HTTP status, a file, a command's output, a count), gate the job with a condition trigger and spend a model turn only when it fires. If every step is mechanical, use a script payload. Use a plain `agentTurn` only for work that needs judgment on every run." — [Payloads, Authoring recurring jobs](https://docs.openclaw.ai/automation/cron-jobs/payloads)
- "A recurring job re-runs the same instructions on every fire, so anything the model works out from scratch costs the same time and tokens each run." Advice: put listing, diffing, dedupe and watermarks in a workspace script run by one `exec` call; name exact tool ids and argument shapes in the prompt; cap `toolsAllow`. — [Payloads](https://docs.openclaw.ai/automation/cron-jobs/payloads)
- "Pick the model for the job's difficulty, not the agent's default. Routine automation (summaries, triage, classification, status checks) runs well on a lighter model." — [Payloads](https://docs.openclaw.ai/automation/cron-jobs/payloads)
- Automatic downgrade offer: when an isolated agent-turn job's whole decision is one numeric comparison on one command's output, and enough runs agree (both outcomes seen, then at least four more consistent runs), the UI offers "Run this automation as a script?" and shows average tokens per checked run. — [Managing jobs](https://docs.openclaw.ai/automation/cron-jobs/managing-jobs)
- `skipIfScratchEmpty` completes the run with no model call; local-model endpoints are TCP-preflighted so a down Ollama server records `skipped` instead of starting a model call. — [Payloads](https://docs.openclaw.ai/automation/cron-jobs/payloads)

**Community cost reports (anecdotal unless stated)**

- A user on X reported a 30-minute heartbeat on Claude Opus sending about 120,000 tokens per call, about $0.75 per request, about 25 requests overnight, $18.75 in one night, projected about $250 per week from idle checks. Reported by Notebookcheck on 2026-02-04; original X post not verified by me. — [Notebookcheck](https://www.notebookcheck.net/18-75-overnight-to-ask-Is-it-daytime-yet-The-absurd-economics-of-OpenClaw-s-token-use.1219925.0.html)
- Same article: Reddit users reported about $8 every 30 minutes for an agent processing Moltbook posts (over $380 per day); the German magazine c't spent over $100 in one day of testing. — [Notebookcheck](https://www.notebookcheck.net/18-75-overnight-to-ask-Is-it-daytime-yet-The-absurd-economics-of-OpenClaw-s-token-use.1219925.0.html)
- Runaway case: with `heartbeat.every: "120m"` configured, a user saw heartbeats fire about once per minute, 11.3M input tokens in one hour on claude-opus-4-6, roughly $20/hour, and later said production cost reached $248/day (version 2026.2.17). Their workaround was `heartbeat.every: "0"` and moving monitoring to cron jobs on Haiku. They proposed a per-run cost cap (`heartbeat.maxCostPerRun`). The issue was closed by the stale bot with no maintainer comment. — [issue #3181](https://github.com/openclaw/openclaw/issues/3181)
- A static call-graph analysis (2026-03-18) found `runHeartbeatOnce` has 15 direct callees and reaches 27 functions within 3 hops, concluding the heartbeat path is "structurally equivalent to a full message-processing pipeline" and that `lightContext` "cannot change the structure of the call chain". It gives no tokens-per-tick figure and no version. — [GraphScope blog](https://graphscope.io/blog/tech/2026/03/18/OpenClaw-User-Token-Cost-Analysis.html)
- One measured data point for "light" isolated runs: an isolated cron run with `lightContext: true` showed `input_tokens: 37375` on 2026.4.10. The reporter later retracted the broader lightContext claim for their own host, so treat this as one unconfirmed sample. — [issue #65161](https://github.com/openclaw/openclaw/issues/65161)
- Related issue titles (not read in full): "Session context bloat: bootstrap files re-injected every turn, wasting 20-30% tokens" (#67419, 2026-04-15, closed); "Prompt-cache: five ways a persistent session rewrites its prefix (21.3M cache-write tokens measured)" (#143017, 2026-09-09, open); "claude-cli: prompt cache fully rewritten whenever the turn's surface changes (webchat / telegram heartbeat / event)" (#186683, 2026-10-28, open); "[Feature]: Per-agent cost budget enforcement at the gateway level" (#42475, 2026-03-10, closed). — [GitHub issue search, openclaw/openclaw](https://github.com/openclaw/openclaw/issues?q=is%3Aissue+heartbeat+token+cost)
- A third-party guide estimates about $50/month for an idle agent on default 30-minute wake-ups with a premium model. Vendor/affiliate content, unverified. — [DEV Community](https://dev.to/lars_winstand/why-does-nobody-talk-about-how-expensive-idle-openclaw-agents-are-56bo)

### Inferences

- At 48 ticks a day, 100K input tokens per tick is 4.8M input tokens a day for an agent that mostly answers "nothing to do". That arithmetic, not any single bug, is why the default heartbeat became a disabled job.
- The mitigation sequence is informative: first knobs on the expensive turn (cheaper model, light context, isolated session, cache-TTL alignment, empty-file skip), then moving the decision out of the model entirely (condition scripts with persisted state, script and command payloads, automatic "switch to script" offers). The second generation is the one the current docs lead with.
- Cache-warming by heartbeat only pays when the periodic turn shares the main session's prefix, which is exactly the configuration that is most expensive per tick. Isolated checks give that benefit up.
- A scheduled turn from a different "surface" can rewrite the prompt cache prefix (issue #186683 title), so a routine primitive should keep the prefix byte-identical between interactive and scheduled turns if it shares a session.

### Gaps

- No official per-run token measurement for a current isolated automation (system prompt plus tool schemas, with and without `--light-context`) was found.
- The 404 on one community "heartbeat cost analysis" page (justinhuangcode.github.io) meant its $6.48/day versus $0.43/day model could not be verified; it is omitted from findings.
- Hacker News and Reddit threads were not read directly; the Reddit and X figures above are second-hand via Notebookcheck.

## 5. Reliability and failure reports

### Takeaway

The recurring failure families were: timers that stop or double-fire, duplicate or missing deliveries around restarts, silent "OK" runs that did nothing, time and timezone confusion, internal heartbeat traffic leaking into chats, and migration breakage. The v2026.8.1 release carries a long list of fixes, and the present docs read as a catalogue of those lessons.

### Cited Findings

- "Gateway Heartbeat timer stops after 1-2 triggers (introduced in v2026.3.8)" (#45772, 2026-03-14, closed, 23 comments). Title only. — [issue #45772](https://github.com/openclaw/openclaw/issues/45772)
- "Heartbeat alternates between sent and ok-token every cycle, effective interval is 2x configured" (#47940, closed). Title only. — [issue #47940](https://github.com/openclaw/openclaw/issues/47940)
- Heartbeat isolated mode (2026.4.10): cadence stalled after config reload; `heartbeat last` reported an `exec-event` as if it were a scheduled heartbeat; commenters traced this to background-command exit notifications enqueueing a system event on the heartbeat session and swapping the HEARTBEAT.md prompt for an exec-event prompt; last-heartbeat state was process-local though documented as persisted. The reporter closed it as not planned on 2026-07-13 after "moving to cron-based scheduling". — [issue #65161](https://github.com/openclaw/openclaw/issues/65161)
- Runaway heartbeat loop: identical heartbeat poll messages injected repeatedly, amplified by Telegram send failures and 600 s agent timeouts retrying; reporter listed missing dedupe, rate limit, backoff and concurrency limits. No fix confirmed in thread; closed by stale bot. — [issue #3181](https://github.com/openclaw/openclaw/issues/3181)
- Time awareness: "Reminders set for wrong times because agent doesn't know current time" (#10841, 2026-02-07, closed); "Heartbeat/Cron 'Current time' timestamp is stale, not refreshing between runs" (#44993, closed). Titles only. — [issue #10841](https://github.com/openclaw/openclaw/issues/10841), [issue #44993](https://github.com/openclaw/openclaw/issues/44993)
- Duplicate delivery: PR #40646 "fix(cron): prevent duplicate proactive delivery on transient retry" kept isolated direct cron sends out of the write-ahead resend queue so retries after restart do not replay messages (references issue #40545). Found via a mirror of the commit, not the upstream PR page. — [commit mirror](https://ayuriel.duckdns.org/Ayuriel/openclaw/commit/6c196c913fc3fde51f3e2e1087ed94a6920fac1f)
- v2026.8.1 fix titles: "Prevent duplicate cron wakes and stale heartbeat races" (#114801), "Prevent stalled schedules, duplicate cron runs, and lost heartbeats" (#115979), "Run main-session cron jobs outside heartbeat active hours" (#105830), "Keep failed heartbeat work pending after alerts" (#118488), "preserve cron wakes across clock jumps and handler replacement" (#129214), "immediate script reminders disappear when heartbeat cadence is disabled" (#129936), "Bound HEARTBEAT.md reads and warn on oversized files" (#101775), "Explain why automation runs do not start" (#105858). — [v2026.8.1 release notes](https://docs.openclaw.ai/releases/2026.8.1/automations-and-scheduling)
- Leaks into chat: "Heartbeat internal output leaks to Telegram user chat (2026.9.3)" (#143278, closed); "Phantom user messages: internal runtime strings (heartbeat poll / async command completion / queued user message) submitted as user prompts" (#151962, closed); "Heartbeat / async system events can interrupt and effectively swallow in-progress replies in Telegram topic sessions" (#64810, closed); "Cron isolated runs deliver claude-cli run narration fused into the announced message" (#121558, open). Titles only. — [GitHub issue search, heartbeat in title](https://github.com/openclaw/openclaw/issues?q=is%3Aissue+heartbeat+in%3Atitle)
- Isolation side effects: "Cron jobs in isolated session cannot access workspace/global skills" (#19795, closed); "Write tool lacks append mode, isolated cron sessions destroy shared files" (#40001, open); "a cron run bound to a persistent session is rejected at admission on session rotation ... every scheduler retry re-enters the same rejection" (#160494, open); Code Mode tool catalog incomplete for scheduled turns, MCP tools missing (#120385, closed). Titles only. — [GitHub issue search, cron in title](https://github.com/openclaw/openclaw/issues?q=is%3Aissue+cron+in%3Atitle)
- Jobs not firing, causes the docs now list: `cron.enabled` false or `OPENCLAW_SKIP_CRON`; Gateway not running continuously; cron `--tz` versus host timezone; job paused because its creating conversation was removed or archived; unresolved execution agent; missing provider account; unfinished heartbeat migration; unresolved "default cron partition" after a state move. — [Troubleshooting](https://docs.openclaw.ai/automation/cron-jobs/troubleshooting)
- Third-party reports (unverified): a second gateway process caused the scheduler to load jobs but never compute next-run times (cited as GitHub #13929); jobs stopped firing after upgrading to v2026.3.8 (cited as #42883) with downgrade as workaround. — [BetterClaw blog](https://www.betterclaw.io/blog/openclaw-cron-not-running)
- Silent-success guards now documented: an interim "on it" style reply triggers one re-prompt for the real result before delivery; execution-denial metadata is recognised so a blocked command is not a green run; an empty model final is a failed run, not a synthetic `NO_REPLY`; a run can finish `ok` after an exec failure, surfaced as a `diagnostic:` warning. — [How automations work](https://docs.openclaw.ai/automation/cron-jobs/how-it-works), [Managing jobs](https://docs.openclaw.ai/automation/cron-jobs/managing-jobs), [Troubleshooting](https://docs.openclaw.ai/automation/cron-jobs/troubleshooting)
- "The scheduler does not classify assistant prose as an execution error": a reply saying the task is blocked is ordinary output and triggers no retry or alert. — [Payloads, Unattended run contract](https://docs.openclaw.ai/automation/cron-jobs/payloads)
- Failure alerting: covered from the first failure when a route exists, 1-hour cooldown between different failures, the same unresolved failure re-raised at most once a day, repeated same-cause failures form one incident. — [Delivery](https://docs.openclaw.ai/automation/cron-jobs/delivery)
- Owner-conversation repair: the first failure of a streak is sent to the conversation that created the job as a system turn so its agent can fix the job (through `automations update` or the helper script) before the user sees an error; if the next run fails too, the normal alert goes to the user. — [Delivery](https://docs.openclaw.ai/automation/cron-jobs/delivery)
- Migration breakage (open, labelled P0 by the triage bot): on 2026.11.5 beta the update refuses config containing the retired `agents.defaults.heartbeat`; removing the key on stable re-enabled the default 30-minute heartbeat, and one machine got 26 system-owned heartbeat jobs. Maintainer steipete reproduced one cause (heartbeat settings in an included file; fix #200721 on main); assignee daniel-lxs found `openclaw agents add` itself writes into `agents.defaults.heartbeat`. — [issue #200224](https://github.com/openclaw/openclaw/issues/200224)
- Sessions and resets: automation and heartbeat wakeups do not extend `sessionStartedAt` or `lastInteractionAt`, after reports that they appeared to prevent `/new`-style rollover. — [Troubleshooting](https://docs.openclaw.ai/automation/cron-jobs/troubleshooting)

### Inferences

- Many of the bugs come from heartbeat and cron being two schedulers sharing one queue and one wake mechanism (`wakeMode: next-heartbeat`, cron lanes deferring heartbeats, exec completions hijacking the heartbeat prompt). Folding heartbeat into cron removed the interaction surface.
- Internal wake messages travelled as user-role text in the main session, which is the common root of the "phantom user message" and "leaks to Telegram" reports. A routine primitive should carry its trigger as typed metadata, not as a fake user message.
- The migration itself became a reliability incident, months long. Retiring a default-on config-driven primitive is expensive; a data-row primitive is cheaper to evolve.

### Gaps

- Most issues are cited by title and state only; root causes and fix PRs for #45772, #47940, #10841, #44993, #143278 and #151962 were not read.
- #13929 and #42883 are cited second-hand from a third-party blog and were not opened.
- No quantitative reliability data (miss rate, duplicate rate) exists in any source found.

## 6. Hooks, webhooks, standing orders and other event triggers

### Takeaway

External events reach the agent through a small HTTP surface (`/hooks/wake`, `/hooks/agent`, mapped `/hooks/<name>`), plus packaged sources (Gmail Pub/Sub, IMAP IDLE, MCP Events) and Gateway-supervised local sources (`on-exit`, `stream`, condition scripts). "Hooks" and "standing orders" are different things: hooks are in-process lifecycle handlers, standing orders are just prompt text in `AGENTS.md`.

### Cited Findings

**Inbound webhooks (Gateway HTTP hooks)**

- Disabled by default. Config: `hooks.enabled`, `hooks.token` (dedicated, sent as `Authorization: Bearer` or `x-openclaw-token`; query-string tokens rejected), `hooks.path`, `hooks.allowedAgentIds`, `hooks.allowRequestSessionKey` (default false), `hooks.allowedSessionKeyPrefixes`. — [Inbound webhooks](https://docs.openclaw.ai/automation/cron-jobs/webhooks)
- `POST /hooks/wake` `{text, mode: "now", agentId}`: enqueues a trusted system event on the agent's **main session**. Response says `queued` or `coalesced` (same wake already the most recent pending event). A full session queue returns 503 rather than evicting. Wake text is not safety-wrapped: "Send only a short notification you control." — [Inbound webhooks](https://docs.openclaw.ai/automation/cron-jobs/webhooks)
- `POST /hooks/agent` `{message, name, agentId, sessionMode, sessionKey, channel, to, deliver, model, thinking, timeout, waitForCompletion}`: submits an agent turn. `sessionMode` defaults to `isolated` (fresh run session, generated `hook:<uuid>` key); `persistent` needs an explicit `sessionKey` plus the opt-ins. Delivery needs both a concrete `channel` and `to`; `channel: "last"` is rejected; with no destination the default `deliver: true` posts a completion system event to the agent's main session. — [Inbound webhooks](https://docs.openclaw.ai/automation/cron-jobs/webhooks)
- HTTP 200 means admission only, not completion or delivery; `waitForCompletion: true` holds the response and returns status, reply disposition (`visible|silent|empty`) and delivery facts, never the model output. An `Idempotency-Key` header replays the same admitted run. — [Inbound webhooks](https://docs.openclaw.ai/automation/cron-jobs/webhooks)
- Mapped hooks: `hooks.mappings` turn a custom path into `wake` or `agent` actions through templates or trusted local JS/TS transforms; a transform returning `null` gives 204 and no run; `forEach` fans out over a payload array. The docs state it is "not durable exactly-once delivery". — [Inbound webhooks](https://docs.openclaw.ai/automation/cron-jobs/webhooks)
- Hook and isolated automation turns share an "unattended run contract": nobody is present to clarify, the final reply must be the deliverable. External hook turns do not get the "job instructions win" override or self-removal guidance "across the external-content boundary". — [Payloads](https://docs.openclaw.ai/automation/cron-jobs/payloads)

**Email**

- Gmail: Google Pub/Sub pushes to `gog gmail watch serve`, which forwards to the Gateway hook. Prerequisites: `gcloud`, `gog`, hooks enabled, a public HTTPS push endpoint (Tailscale Funnel recommended), and a sandbox backend. — [Gmail PubSub](https://docs.openclaw.ai/automation/cron-jobs/gmail)
- Recommended shape: a dedicated `mail_reader` agent with `sandbox.mode: "all"`, `workspaceAccess: "none"`, minimal tool profile with fs/runtime/web/browser/cron denied; a mapping with `forEach: "messages"`, `sessionKey: "hook:gmail:{{messages[0].id}}"` (one isolated session per email), a `messageTemplate` that says to treat the email as untrusted data, `deliver: false`. A Gmail hook model override sits second in the isolated-run model precedence. — [Gmail PubSub](https://docs.openclaw.ai/automation/cron-jobs/gmail), [Payloads](https://docs.openclaw.ai/automation/cron-jobs/payloads)
- IMAP plugin: watches an existing mailbox (IMAP IDLE), starts a separate isolated restricted-reader session per allowed sender's message, needs no public webhook, does not backfill. — [IMAP email trigger](https://docs.openclaw.ai/automation/imap)

**MCP Events**

- An opt-in `mcp-events` plugin subscribes to a remote MCP server's events; the server sends signed webhooks; OpenClaw durably accepts them and runs an **existing Automation's** instructions, tool policy, delivery and history. "Events do not introduce another scheduler." Polling and push streams are not supported. — [MCP Events](https://docs.openclaw.ai/automation/mcp-events)

**Local event sources (part of the automation schema)**

- `on-exit`: fire once when a watched command exits; the job disables itself when its payload is queued. `stream`: supervised argv command whose lines fire the job, with `mode: line|match`, `batchMs` (default 250, 50 to 5000), `maxBatchBytes` (default 16384), a built-in 30-second trigger interval, restart with backoff, and an error state after five consecutive runs shorter than 60 s. No native file-watch or WebSocket source; the docs suggest `tail -F` or `websocat` as the stream command. — [Schedules](https://docs.openclaw.ai/automation/cron-jobs/schedules)
- Security framing: condition scripts and script payloads "run unattended by default with the owning agent's full tool policy, including exec"; kill switches are `cron.triggers.enabled: false` and the launch-time `OPENCLAW_DISABLE_CRON_HOST_EXECUTION=1`. — [Schedules](https://docs.openclaw.ai/automation/cron-jobs/schedules), [Managing jobs](https://docs.openclaw.ai/automation/cron-jobs/managing-jobs)

**Internal hooks**

- Small JS/TS handlers (`HOOK.md` plus a handler) run in the Gateway process on lifecycle events (`/new`, `/reset`, `/stop`, compaction, gateway startup, message flow). They are trusted, unsandboxed code, separate from HTTP ingress and from plugin hooks (`api.on(...)`, which can intercept tool calls). — [Hooks](https://docs.openclaw.ai/automation/hooks), [Automation overview](https://docs.openclaw.ai/automation)

**Standing orders and standing intents**

- Standing orders are prose "programs" (scope, trigger, approval gate, escalation) written in `AGENTS.md`, which is injected into every session. They define what the agent may do; an automation defines when. The automation prompt should reference the standing order rather than duplicate it ("Execute daily inbox triage per standing orders"). — [Standing orders](https://docs.openclaw.ai/automation/standing-orders)
- Standing intents (new in 2026, stored per agent in SQLite) are event-conditioned reminders ("when someone mentions the launch checklist, remind me to confirm the rollback owner"). Matching is a rule-based FTS keyword prefilter on each eligible user turn with **no model call**; a hit injects a short hidden context block. Defaults: 24 h cooldown, maximum 3 fires, 90-day expiry. Cancellation is explicit and durable, never inferred. — [Standing intents](https://docs.openclaw.ai/concepts/standing-intents)
- The docs split intentions into three tiers: time-based (scheduled task), event-based (standing intent), aspiration (Markdown note with a review date). — [Standing intents](https://docs.openclaw.ai/concepts/standing-intents)

**Removed primitives**

- "The shared Tasks ledger, TaskFlow orchestration API, and TaskFlow Webhooks plugin have been removed." Multi-step deterministic pipelines with approval gates are now Lobster, a small DSL run as one tool call with resume tokens. — [Automation overview](https://docs.openclaw.ai/automation), [Lobster](https://docs.openclaw.ai/automation/taskflow)
- In v2026.6.1 Background Tasks was an activity ledger (not a scheduler) for ACP runs, subagents, isolated cron runs and CLI operations, with states `queued → running → succeeded|failed|timed_out|cancelled|lost` and 7-day retention. — [tasks.md, openclaw@2026.6.1](https://cdn.jsdelivr.net/npm/openclaw@2026.6.1/docs/automation/tasks.md)
- "The inferred commitments experiment was removed in v2026.8.1: OpenClaw no longer extracts follow-ups from conversations or delivers them through heartbeat." — [Automation overview](https://docs.openclaw.ai/automation)

### Inferences

- Every external-content path ends in the same shape: an isolated, per-event session on a restricted reader agent with delivery off, and only a short controlled notice goes to the main session. The split between `wake` (trusted, short, main session) and `agent` (untrusted, wrapped, isolated) is the core safety idea.
- Event sources converge on the automation as the single unit of instructions, tool policy, delivery and history (MCP Events "runs an existing Automation"; stream and on-exit are schedule kinds). The trigger varies; the job record does not.
- Standing intents show the same cost lesson as condition triggers: prospective memory is matched by code and the model sees only the hit.

### Gaps

- The `/gateway/config-hooks` reference (payload limits, batch caps, retry cache lifetime) was not read.
- No direct file-change trigger was found in the docs; whether a plugin provides one is unknown.

## 7. Best practice and regrets, from maintainers and power users

### Takeaway

The project's own late-2026 docs amount to a list of reversals: one scheduler instead of two, explicit jobs instead of inferred or ambient behaviour, code instead of a model for "did anything change", and visible failure instead of silent disabled states. Power users reached the same place earlier by turning heartbeat off and using cron with a cheap model.

### Cited Findings

- Removed or retired in 2026: the heartbeat runner and `HEARTBEAT.md`; inferred commitments; the Tasks ledger, TaskFlow and TaskFlow Webhooks; the weekly Skill Workshop curator job; `cron.store` JSON files. — [Automation overview](https://docs.openclaw.ai/automation), [Payloads](https://docs.openclaw.ai/automation/cron-jobs/payloads), [Managing jobs](https://docs.openclaw.ai/automation/cron-jobs/managing-jobs)
- "For reminders or scheduled work, create an explicit automation. Automations are an alternative with a schedule and instructions you choose; they do not restore inferred follow-ups." — [Automation overview](https://docs.openclaw.ai/automation)
- "Each independently scheduled task belongs in its own job." "Scratch is not a scheduler. Put recurring work in separate automation jobs, not a `tasks:` block." — [Automation overview](https://docs.openclaw.ai/automation), [Heartbeat migration](https://docs.openclaw.ai/gateway/heartbeat)
- "Keep standing instructions in the automation's prompt so they survive scratch updates", because the model's `scratch_set` replaces the whole scratch and can overwrite a user's checklist. — [Heartbeat migration](https://docs.openclaw.ai/gateway/heartbeat)
- "Keep instructions explicit: name the sources or checklist, do not infer old tasks from past chats, and report changes that need attention. A human check-in is a separate job with an intentional cadence." — [Schedules](https://docs.openclaw.ai/automation/cron-jobs/schedules)
- "Author watchers around actionable state, not only success: a watcher that goes quiet when its check fails or times out looks healthy while broken." Deduplicate against persisted `trigger.state`; "do not rely on model or process memory". — [Schedules](https://docs.openclaw.ai/automation/cron-jobs/schedules)
- "Do not use a change-only gate for an explicitly requested recurring report or digest: that job should deliver at its requested cadence even if the observations are unchanged." — [Schedules](https://docs.openclaw.ai/automation/cron-jobs/schedules)
- "When a run fails, make it fail instead of posting the error yourself ... The scheduler owns failure accounting." — [Payloads](https://docs.openclaw.ai/automation/cron-jobs/payloads)
- "A completed model run is not proof that the requested task succeeded." — [Payloads](https://docs.openclaw.ai/automation/cron-jobs/payloads)
- Keep detailed instructions in a workspace file next to the helper script and have the job message reference it, "so most fixes need only workspace file edits, not a job update". — [Payloads](https://docs.openclaw.ai/automation/cron-jobs/payloads)
- `idleOnly` caveat: it checks the whole agent, and "on busy shared agents, continuations may defer indefinitely". — [Schedules](https://docs.openclaw.ai/automation/cron-jobs/schedules)
- Research cited by the docs for the standing-intent design: prospective recall "decays as context grows and can drift into an always-remind heuristic" (TriggerBench, arXiv:2606.23459) and proactive systems "frequently overact and struggle with event cancellation" (ProEvent, arXiv:2607.17701). I did not open the papers. — [Standing intents](https://docs.openclaw.ai/concepts/standing-intents)
- Power-user outcomes: one reporter disabled heartbeat and moved monitoring to cron jobs on Haiku after a $248/day incident; another closed a long heartbeat bug thread after "moving to cron-based scheduling"; a fleet operator in the migration thread says 11.x "prefers a standalone cron/automation". — [issue #3181](https://github.com/openclaw/openclaw/issues/3181), [issue #65161](https://github.com/openclaw/openclaw/issues/65161), [issue #200224](https://github.com/openclaw/openclaw/issues/200224)
- Still-open user asks: end conditions for recurring jobs (`--until`, `--max-runs`, run counter) (#130247, open); a per-run or per-agent cost cap was requested in #3181 and #42475 (the latter closed; outcome not read). — [issue #130247](https://github.com/openclaw/openclaw/issues/130247), [issue #3181](https://github.com/openclaw/openclaw/issues/3181)

### Inferences

- Lessons a "routine" designer can take, in rough priority order:
  1. One primitive, stored as a row, with its own schedule, context, delivery and history. Do not run a second ambient loop beside it.
  2. Decide the context source per routine (fresh, bounded tail of a conversation, or a named persistent thread) and never default to "the whole main chat".
  3. Make the no-op path free: a deterministic gate with persisted state decides whether the model is called at all.
  4. Create from a run the user has already seen, confirm in one plain sentence, test-run immediately, and create enabled.
  5. Record ran, delivered and completed separately, and never auto-replay anything that may have had side effects.
  6. Send the first failure to the agent that owns the routine for self-repair, then to the human; dedupe alerts by cause.
  7. Give recurring routines an end condition and a cost ceiling from day one; OpenClaw still lacks both and users keep asking.
  8. Carry triggers as typed events, never as fake user messages in a chat session.
- The authority model (whose permissions a job runs with after its creator's role, device or conversation changes) consumes more documentation than scheduling itself. A simpler ownership rule decided early would avoid most of that.

### Gaps

- No first-person maintainer retrospective (post, talk or ADR) on the automation redesign was found; "regrets" here are read off what was removed and what the docs now warn against.
- Hacker News and Reddit discussions of best practice were not read directly.
