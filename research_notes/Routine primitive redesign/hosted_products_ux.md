# Hosted products: UX of scheduled, recurring and event-triggered agent work (state at December 2026)

Reading notes for the report writer:

- "Official" means a vendor help-centre or docs page I fetched on 2026-12-12. "Snippet only" means I saw the claim in a search-result summary and did not open the page; treat it as weaker.
- Several products were renamed during 2026: Claude Code "routines" are now "cloud scheduled tasks"; Perplexity "Tasks" are now "Automations in Computer"; Microsoft "scheduled prompts" are now "scheduled tasks"; Devin "scheduled sessions" are now "automations with a Schedule trigger". ChatGPT Pulse is reported as being retired into Scheduled Tasks (snippet only).
- The Cursor docs URL `cursor.com/docs/cloud-agent/automations.md` answered with a 308 redirect to `docs.grok.com/build/agents-window/cloud-agent/automations.md`, and the page there calls the product "Grok Build Automations". I did not verify why (rebrand, acquisition or otherwise). Findings from that page are labelled "Cursor/Grok Build" and the product identity should be checked before it is named in a report.

## 1. Creation: natural language, form, or both? Confirmation card? Ambiguous times, timezones, travel? Proactive suggestion?

### Takeaway

Every assistant-style product now offers both paths: say it in chat and get a confirmation the user approves, or fill a short form on a "Scheduled" page. The form fields have converged on name, instructions, when, and little else. Timezone handling is the weak point: most products pin the schedule to the zone (or location) at creation and make the user ask for a change after travelling.

### Cited Findings

- ChatGPT: two creation paths. On the Scheduled page, "New task", describe what to do and choose when. In conversation, ask (example given: "Let me know when my package is delivered") and ChatGPT confirms the task in the chat. Event-triggered tasks are created by describing the event and action, then reviewing the generated Trigger, Condition and Prompt and completing authorization. (official) — [OpenAI help](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt)
- Claude (chat / Cowork): describe the task and cadence in any conversation, answer Claude's clarifying questions, then review a proposed name, schedule and instructions and click "Schedule". Cowork also has "New task > Create with Claude" (same flow) and "Set up manually" (modal with task name, prompt, approval mode, frequency, optional model, optional working folder). (official) — [Claude support](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-cowork)
- Claude Code cloud scheduled tasks (formerly routines): created on the web form or from the CLI with `/schedule` plus a plain description, e.g. `/schedule daily PR review at 9am` or `/schedule clean up feature flag in one week`. For one-off runs "Claude resolves the phrase against the current time and confirms the absolute timestamp before saving." (official) — [Claude Code docs](https://code.claude.com/docs/en/routines)
- Claude Code `/loop`: when the interval does not map to a clean cron step (7m, 90m) it is rounded "and Claude tells you what it picked". One-shot reminders are plain language ("remind me at 3pm to push the release branch") and Claude "confirms when it will fire". (official) — [Claude Code docs](https://code.claude.com/docs/en/scheduled-tasks)
- Claude Code Desktop: a form, or describing it in a session ("set up a daily code review that runs every morning at 9am"); "remind me at 3pm tomorrow to check the deploy" creates a one-time task that disables itself after firing. The form's Description is auto-filled from the instructions. (official) — [Claude Code docs](https://code.claude.com/docs/en/desktop-scheduled-tasks)
- Gemini scheduled actions (chat): include when and how often in the prompt; Gemini replies with a schedule summary. A Scheduled page with a form also exists. (official) — [Google support](https://support.google.com/gemini/answer/16316416)
- Gemini task schedules: create conversationally in a task thread or Live (voice) chat, or on the Scheduled page (name, plan instructions, when); "Run now" is offered to test. (official) — [Google support](https://support.google.com/gemini/answer/17094710)
- Perplexity (Automations in Computer, replacing Tasks): describe the recurring task in plain language; "Computer proposes a schedule for you to confirm." Before creation it reminds the user that each run uses credits. (official) — [Perplexity help](https://www.perplexity.ai/help-center/en/articles/11521526-perplexity-tasks)
- Devin: from the Automations page, or from an existing session via sidebar "Schedule Devin", which opens the editor with that session's prompt already filled in. (official) — [Devin docs](https://docs.devin.ai/product-guides/scheduled-sessions)
- Cursor/Grok Build: form, Marketplace templates, or an `/automate` skill in a local agent session where the user describes the workflow and the agent configures triggers, instructions and tools. (official page, product identity uncertain, see note at top) — [docs](https://cursor.com/docs/cloud-agent/automations)
- Poke: automations are written as plain text in the message thread (iMessage, SMS, Telegram); no app to install, onboarding is entering a phone number. Pre-made "recipes" install with one button plus any service authorization, and users can share automations. (press, 2026-04-08) — [TechCrunch](https://techcrunch.com/2026/04/08/poke-makes-ai-agents-as-easy-as-sending-a-text/)
- Timezone, ChatGPT: paid plans run "at a specific time"; free plans use flexible windows (morning, afternoon, night). (official) — [OpenAI help](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt)
- Timezone, Gemini tasks: "Time-based schedules are locked to the time zone where they were created, and keep that schedule after travel"; the user asks Gemini to edit the schedule to use the new zone. (official) — [Google support](https://support.google.com/gemini/answer/17094710)
- Location, Gemini chat schedules: a location-related schedule keeps using the location where it was created for all future responses; to change it the user creates a new schedule or edits it to name a location. (official) — [Google support](https://support.google.com/gemini/answer/16316416)
- Timezone, Claude Code cloud: preset frequencies take the time in the user's local zone; a raw five-field cron is UTC unless prefixed with `CRON_TZ=`. (official) — [Claude Code docs](https://code.claude.com/docs/en/routines)
- Timezone, Devin: times display in the viewer's local zone and are stored as UTC; the editor converts. (official) — [Devin docs](https://docs.devin.ai/product-guides/scheduled-sessions)
- Timezone, Perplexity: times entered in local zone; the dashboard shows the next run in the user's zone. (official) — [Perplexity help](https://www.perplexity.ai/help-center/en/articles/11521526-perplexity-tasks)
- Timezone, n8n: the Schedule Trigger uses the workflow timezone, else the instance timezone. Community reports of a "9 AM workflow fired at 1 AM" trace to server/container zone. — [n8n docs](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.scheduletrigger); [n8n community](https://community.n8n.io/t/my-9-am-workflow-fired-at-1-am-the-schedule-trigger-timezone-gotcha-and-the-fix/322339)
- Vague time words are blamed for late or wrong-day runs in ChatGPT ("tomorrow morning", "every afternoon"); the suggested fix is explicit time, days and zone. (third-party vendor blog with a competing product, unsourced user reports) — [Carly blog](https://www.usecarly.com/blog/chatgpt-scheduled-tasks-not-working/)
- iOS Shortcuts: a new personal automation defaults to asking before each run; the user later switches off "Ask Before Running" and, separately, "Notify When Run". (snippet only) — [Apple support](https://support.apple.com/guide/shortcuts/apd602971e63/ios)
- Google Home has a "Help me create" path for automations (title only seen). — [Google support](https://support.google.com/googlehome/answer/15684131)

### Inferences

- The lowest-friction creation flow seen is: user says it in chat, assistant asks at most a clarifying question, assistant shows a card with name, schedule as an absolute time, and instructions, user taps one button. Claude, Perplexity and Gemini all do a version of this.
- "Schedule from this conversation" (Devin) removes the need to restate the prompt and is cheap to build on a chat product.
- No product I read auto-follows the user across timezones. All pin to the creation zone and rely on an edit-by-chat. A product that detects a device zone change and asks once ("you are in a new zone, keep 8:00 local or 8:00 home time?") would be ahead of the field.
- Echoing the resolved absolute timestamp, and telling the user when an interval was rounded, is the cheapest defence against the "ran at the wrong time" complaint.

### Gaps

- I found no official statement from any product that the assistant proposes a routine unprompted after noticing a repeated request. Pulse (see section 4) was proactive about content, not about creating schedules. Not found does not mean it does not exist.
- Lindy, Zapier Agents and Manus creation flows were not read from primary pages (Manus docs URLs returned 404 for me; Lindy and Zapier seen as snippets only).
- Microsoft's end-user creation flow was not read; only the admin page was fetched.

## 2. Model: parts, trigger kinds, granularity, minimum interval, caps

### Takeaway

The shared shape is trigger(s) + optional plain-language condition + instruction + delivery, with an OR over multiple triggers. Assistant products enforce an hourly floor for scheduled runs and a small cap on active automations (3 to 50); developer tools allow cron and webhooks, and only in-session loops go down to one minute.

### Cited Findings

- ChatGPT event-triggered tasks expose three reviewable parts: Trigger, Condition, Prompt. Supported event sources: Gmail (filter by sender or subject), Slack (channel must include @ChatGPT), GitHub (pull request activity in authorized repos). (official) — [OpenAI help](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt)
- ChatGPT granularity: Free is one-time or at most once a day in flexible windows; eligible paid plans up to once per hour at a specific time, and "ChatGPT may start the task up to five minutes before or after that time". Event-triggered: up to 30 runs per hour and 720 per day across all such tasks; multiple events may be grouped. (official) — [OpenAI help](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt)
- ChatGPT active-task caps: Free and Go 3, Plus 5, Business and Edu 10, Pro and Enterprise 15. At the cap the user must pause or delete one, or wait for one to finish. (official) — [OpenAI help](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt)
- Claude Code cloud scheduled task parts: prompt, repositories, connectors, environment, triggers. Trigger kinds: Schedule (recurring or one-off at a timestamp), API (HTTP POST to a per-task `/fire` endpoint with a bearer token, optional freeform `text` body), GitHub event (pull request events with filters such as base branch, head branch, labels, is-draft). Several triggers can be combined. (official) — [Claude Code docs](https://code.claude.com/docs/en/routines)
- Claude Code cloud minimum interval: cron "expressions that run more often than once per hour are rejected". Hourly limits: 100 scheduled runs per hour per account (excess waits); 30 per hour per task for Run now, API fires and re-arming a one-off (excess fails); GitHub events have per-task and per-account hourly caps and excess events are dropped. No overage on these. (official) — [Claude Code docs](https://code.claude.com/docs/en/routines)
- Claude Code API-trigger payload is wrapped as untrusted data; the saved prompt must opt in to acting on it ("Investigate the alert described in the routine-fire-payload block"), so that text from a leaked token arrives "labeled as untrusted data rather than as direct instructions". Token is shown once, per task, revocable and rotatable. (official) — [Claude Code docs](https://code.claude.com/docs/en/routines)
- Claude Code scheduling tiers: Cloud (min 1 hour), Desktop (1 minute when Claude sets it, 1 hour in forms; presets Hourly, Daily, Weekdays, Weekly, Manual, Custom cron), `/loop` (1 minute; up to 50 tasks per session; self-paced mode picks 1 minute to 1 hour per iteration). (official) — [Claude Code docs](https://code.claude.com/docs/en/scheduled-tasks); [Desktop docs](https://code.claude.com/docs/en/desktop-scheduled-tasks)
- Claude Cowork frequency options: hourly, daily, weekly, weekdays, or manual (run on demand). No numeric caps stated. (official) — [Claude support](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-cowork)
- Gemini chat scheduled actions: up to 10 active schedules. (official) — [Google support](https://support.google.com/gemini/answer/16316416)
- Gemini task schedules: with AI Pro or Ultra, time-based (once, hourly, daily, weekly, monthly, yearly), Gmail monitors (email matches a Gmail filter) and topic monitors (news, finance, sports, local events). Without a subscription or on AI Plus, at most once a day within an overnight, daytime or evening window. Caps: 50 active schedules on Pro/Ultra, 10 otherwise; up to 15 tasks concurrent, and a schedule will not run if 15 are already running. (official) — [Google support](https://support.google.com/gemini/answer/17094710)
- Perplexity Automations: cadences "as often as every 15 minutes", hourly, daily, weekday, weekly, monthly, custom. Custom webhook triggers: 10 run starts per rolling 60 seconds per automation, body up to 256 KiB. Webhook triggers skip the plain-language condition check. (official) — [Perplexity help](https://www.perplexity.ai/help-center/en/articles/11521526-perplexity-tasks)
- Microsoft Copilot scheduled tasks: "up to 10 active and 50 total schedules per user". Legacy Power Platform scheduled prompts retire 2026-12-31 and must be recreated. (official, page updated 2026-12-08) — [Microsoft Learn](https://learn.microsoft.com/copilot/microsoft-365/scheduled-prompts)
- Cursor/Grok Build parts: triggers (any one fires the run), prompt, optional tools (PR creation, PR comments, Slack, MCP servers, memories, computer use), repository setup, model. Trigger kinds: schedule (preset or cron), source control events (GitHub, GitLab, Bitbucket), Slack (message, emoji reaction, channel created; public channels only), webhook, Linear, Sentry, PagerDuty. (official page, identity uncertain) — [docs](https://cursor.com/docs/cloud-agent/automations)
- Devin: Every hour, Every day, Every week, Run once, or Custom cron; recurring or one-time. (official) — [Devin docs](https://docs.devin.ai/product-guides/scheduled-sessions)
- Poke examples imply time triggers (morning, daily) and event triggers (email from a given sender, flight check-in); a reviewer describes an automation that checks location before meetings. No formal trigger model is published in the sources read. (press and review, snippet for the review) — [TechCrunch](https://techcrunch.com/2026/04/08/poke-makes-ai-agents-as-easy-as-sending-a-text/); [Product Hunt review](https://www.producthunt.com/p/general/a-week-with-poke-review-a-promising-start-for-a-proactive-ai-assistant)
- Home Assistant: trigger / condition / action, plus a run "mode" that decides what happens when a trigger fires during a run: single (default, new trigger dropped with a warning), restart, queued, parallel; `max` defaults to 10 for queued and parallel. (snippet only) — [Home Assistant docs](https://home-assistant.io/docs/automation/modes)
- Google Home: starters (any one starts it), optional conditions (any or all), actions. (snippet only) — [Google support](https://support.google.com/googlehome/answer/15684394)
- IFTTT: polling triggers are checked hourly on Free, every 15 minutes on Starter, every 5 minutes on Pro; IFTTT says intervals are not guaranteed. Free applet cap is disputed between sources (2 applets per a 2023 IFTTT notice versus third-party pages claiming otherwise). (snippet only) — [IFTTT help](https://help.ifttt.com/hc/en-us/articles/4412435510171); [IFTTT 2023 notice](https://ifttt.com/explore/updates-to-free-tier-2023)
- Zapier Agents: a trigger "determines when and why your agent runs"; Schedule by Zapier offers hourly, daily, weekly and custom; billing unit is the "activity". (snippet only) — [Zapier help](https://help.zapier.com/hc/en-us/articles/45697369669517-Zapier-Agents-agent-is-not-running)

### Inferences

- A one-hour floor for cloud-run recurring work is the norm among assistant products (ChatGPT paid, Claude cloud, Gemini). Perplexity's 15 minutes is the outlier. Sub-hour polling is offered only where the run is cheap or local (`/loop`, Desktop when Claude sets it).
- Free tiers replace exact times with windows ("morning", "overnight"). This is a load-spreading device presented as a simpler choice, and it also sidesteps most timezone precision problems.
- The plain-language condition evaluated before the main run (ChatGPT "Condition", Perplexity "condition check") is the LLM-era version of Home Assistant conditions. It serves two purposes: it filters event noise and it is the mechanism behind "only notify me if".
- Home Assistant's run mode answers a question none of the assistant docs state as a setting: what happens if a trigger fires while the previous run is still going. Claude Desktop answers it implicitly (run skipped, reason recorded); Gemini caps concurrency at 15.
- Webhook text treated as untrusted data (Claude Code) is worth copying for any API or email trigger on a personal agent.

### Gaps

- No published active-automation cap for Claude (chat, Cowork or Code), Perplexity, Devin, Cursor/Grok Build or Poke in the pages read.
- Manus: docs say the cap "depends on your plan" and to check Settings (snippet only); the page 404'd on fetch. — [Manus docs](https://www.manus.im/docs/features/scheduled-tasks)
- Location triggers: only seen in iOS Shortcuts (Arrive, Leave) and a Poke reviewer's anecdote. No assistant product documents a location trigger.
- Calendar-event triggers: not found as a first-class trigger in any page read.
- Lindy and n8n agent trigger catalogues not read from primary pages.

## 3. Run context: same conversation or fresh? Memory and connectors? Approval or login needed while unattended?

### Takeaway

Products split on thread model: ChatGPT and Gemini chat post each run into the task's own conversation; Claude, Devin and Perplexity background runs start a fresh session per run. The unattended-approval problem has three answers in the wild: pause and wait, proceed without the tool, or let a classifier decide. None is silent-free; "task paused because it re-asked for approval" is a live complaint.

### Cited Findings

- ChatGPT offers a "Same chat for every run" option; when the chat hits its length limit reports move to a new chat, and background steps such as web searches count toward that limit. Monitoring tasks "can use prior run information and stop when an end condition is met". (official) — [OpenAI help](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt)
- ChatGPT limits on context: tasks in a project cannot access that project's files; voice chats, GPTs and locked chats are unsupported. (official) — [OpenAI help](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt)
- ChatGPT approvals: "Actions that send messages or change external data may require approval, which pauses the task until reviewed." Troubleshooting advice for a stalled event task: look for a paused task or pending approval and check the app connection is still authorized. (official) — [OpenAI help](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt)
- Claude Cowork: "Each run is its own Cowork session". Approval mode is a per-task setting. A connector tool set to "Always ask", or one needing organizational approval, "may pause the task waiting for your answer or let it finish without that tool". (official) — [Claude support](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-cowork)
- Claude Code cloud: each run is a new full session (fresh clone of repos). All connected connectors are included by default and the user is told to remove unneeded ones because included connectors can write. Runs start in auto mode, where "a classifier model allows or blocks actions that would otherwise wait for your approval"; after repeated blocks a permission prompt appears in the run's session "and waits until someone answers it". In a project, a run can continue an existing thread instead. Actions through connectors "appear as you". (official) — [Claude Code docs](https://code.claude.com/docs/en/routines)
- Claude Code Desktop: fresh session per run; each task has its own permission mode. Recommended setup ritual: click Run now once, watch for prompts, choose "always allow" for each; approvals are saved per task and listed in an "Always allowed" panel where they can be revoked. Tools marked `requiresUserInteraction` stall every run. (official) — [Claude Code docs](https://code.claude.com/docs/en/desktop-scheduled-tasks)
- Claude Code `/loop`: runs inside the open session, inherits its context, tools and permissions; fires between turns, never mid-response. (official) — [Claude Code docs](https://code.claude.com/docs/en/scheduled-tasks)
- Claude Code: if the GitHub connection is missing or expired, the task skips runs for up to 72 hours and resumes on its own if reconnected; after 72 hours it turns off. (official) — [Claude Code docs](https://code.claude.com/docs/en/routines)
- Gemini chat: History must be on; each schedule has its own chat; connected apps must be connected. Responses are prepared up to an hour ahead, so fast-moving data is stale on delivery. (official) — [Google support](https://support.google.com/gemini/answer/16316416)
- Perplexity: "Most tasks run in the background with no prior conversation context"; tasks that generate documents, drive a browser, publish websites or need conversation context run attended. If a connector disconnects, Computer prompts to reconnect; "If a task is stuck or needs input, Computer notifies you instead of guessing." (official) — [Perplexity help](https://www.perplexity.ai/help-center/en/articles/11521526-perplexity-tasks)
- Cursor/Grok Build: a "memories" tool persists named entries across runs of the same automation (`MEMORIES.md` by default), on by default, viewable and editable in the UI; the page warns that untrusted input can create misleading memories. Runs execute as the creator or as a service account. If an MCP server rejects credentials, the run continues without it and logs an "MCP authentication failed" event. (official page, identity uncertain) — [docs](https://cursor.com/docs/cloud-agent/automations)
- Devin: each run is a new session, executing as the last user who edited the schedule. (official) — [Devin docs](https://docs.devin.ai/product-guides/scheduled-sessions)
- Lindy: per-action "Ask for Confirmation" toggle; with it on, a side-effecting step pauses the run and holds the output as a draft for approval in app or by email. (snippet only) — [Lindy docs](https://docs.lindy.ai/testing/human-in-the-loop)
- ChatGPT user-reported: the scheduled runtime lacks things the live chat had (an app, file, GPT, approval), so a task works manually and fails on schedule. (vendor blog, unsourced reports) — [Carly blog](https://www.usecarly.com/blog/chatgpt-scheduled-tasks-not-working/)

### Inferences

- Fresh-session-per-run avoids context rot and length limits but loses "what did I tell you last time". Products patch this with a small per-automation memory (Cursor/Grok Build) or by letting monitors read prior-run info (ChatGPT). A per-routine notes file is the minimum viable bridge.
- Same-thread delivery keeps the history readable in one place but hits length limits; ChatGPT's roll-over to a new chat is the admitted cost.
- The "test run that harvests approvals" pattern (Claude Desktop) converts unattended-approval failure into a one-time attended setup step. Combined with Lindy's "hold as draft" for side effects, it gives a clear rule: reads run freely, writes either were pre-approved for this routine or are held as drafts.
- Proceeding without a failed connector (Cursor/Grok Build, Cowork option) trades a stall for the risk of a confident answer built on missing data. It only works if the result states plainly what was unavailable.

### Gaps

- Claude Agent SDK guidance on long-running and scheduled agents was not researched (ran out of call budget); no findings to report.
- Whether ChatGPT scheduled runs can read saved memories is not stated on the page read (shared links exclude them, which is a different statement).
- How each product handles an expired website login inside a browser-driving run was not found, beyond Perplexity saying browser tasks run attended.

## 4. Delivery: channels, noise control, run history

### Takeaway

Delivery defaults to an in-app result plus an optional push or email, set globally rather than per task in most products. The clearest anti-noise rule published is Perplexity's "if a run finds nothing new, you aren't notified"; Devin defaults email to failures only. Run history exists everywhere, but a "succeeded" row usually means the session ended, not that the job was done.

### Cited Findings

- ChatGPT: notification channel is chosen under Settings > Notifications as Push, Email or both; mobile push requires creating the task in a supported mobile app with notification permission. A completed run consumes plan usage "even without posting an update". Results or notifications may arrive late. (official) — [OpenAI help](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt)
- Gemini chat: on web the schedule's chat is marked unread; on mobile a device notification. (official) — [Google support](https://support.google.com/gemini/answer/16316416)
- Perplexity: channels are in-app (default), mobile push, web push and email; each notification links to the task's session; "If a run finds nothing new, you aren't notified." (official) — [Perplexity help](https://www.perplexity.ai/help-center/en/articles/11521526-perplexity-tasks)
- Devin: email notification setting per schedule is Always, On failure only (default) or Never; optional Slack channel updates. Past Sessions tab lists every session a schedule created. (official) — [Devin docs](https://docs.devin.ai/product-guides/scheduled-sessions)
- Claude Cowork: the Scheduled page shows upcoming and past runs; each run is a session reviewed when ready. Notifications are not described. (official) — [Claude support](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-cowork)
- Claude Code cloud: History list per task with status filter Succeeded, Failed, Cancelled. The docs warn: "These outcomes say how the session ended, not whether Claude completed the work your prompt describes"; blocked network requests and missing connector tools show in the transcript, not on the row. From the CLI the user can ask `/schedule why did my nightly review do nothing this morning?` and Claude reads the run log and explains. (official) — [Claude Code docs](https://code.claude.com/docs/en/routines)
- Claude Code Desktop: history includes skipped runs, and hovering a skipped entry gives the reason (computer asleep, previous run still in progress, other tasks already running). A notification is shown when a catch-up run starts. (official) — [Claude Code docs](https://code.claude.com/docs/en/desktop-scheduled-tasks)
- Claude Code `/loop` example prompt builds quietness into the instruction: "If everything is green and quiet, say so in one line." (official) — [Claude Code docs](https://code.claude.com/docs/en/scheduled-tasks)
- Cursor/Grok Build: delivery is a tool the agent is given: "Send to Slack" (chosen or agent-selected channel) or "Comment on Pull Request". (official page, identity uncertain) — [docs](https://cursor.com/docs/cloud-agent/automations)
- Poke: delivery is a message in the same thread the user already texts (iMessage, SMS, Telegram). (press) — [TechCrunch](https://techcrunch.com/2026/04/08/poke-makes-ai-agents-as-easy-as-sending-a-text/)
- ChatGPT Pulse (launched 2025-09-25): overnight asynchronous research from memory, chat history and feedback, delivered as a set of daily cards; "Curate" to say what to see or avoid tomorrow; thumbs up/down per card with viewable, deletable feedback history; connected apps (Gmail, Calendar) optional and off by default; each day's content deleted after one day unless saved; Pro only at launch. (launch post plus help-page content seen as snippet) — [OpenAI launch post](https://openai.com/index/introducing-chatgpt-pulse/)
- Pulse retirement: a search summary of the OpenAI help page says Pulse is being retired within 14 days of an undated notice and that recurring briefings move to Scheduled Tasks. The page returned 404 when fetched, and the summary itself notes conflicting versions. Treat as unconfirmed. (snippet only) — [OpenAI help](https://help.openai.com/en/articles/12293630-chatgpt-pulse)
- iOS Shortcuts: "Notify When Run" is a per-automation toggle available once "Ask Before Running" is off (iOS 15.4 onward); users had long complained about a notification on every run. (snippet only) — [MacRumors](https://www.macrumors.com/how-to/turn-off-notifications-automations-shortcuts)
- OpenAI forum user (reported 2026-10-06): "A run entry alone made it look like the task had worked, even though there was nothing to read"; asks for separate states for triggered, completed and result published. (user report) — [OpenAI community](https://community.openai.com/t/scheduled-tasks-are-breaking/1390827)

### Inferences

- Three noise controls recur and stack: (a) a condition in the routine so the run ends silently when nothing matched, (b) a per-routine notify level (always, only when something to report, only on failure), (c) a digest surface that expires (Pulse cards gone after a day). Perplexity's default of (a) without the user asking is the most opinionated.
- Silent-when-nothing-new needs a visible audit trail to be trusted; otherwise it is indistinguishable from a missed run. Claude Desktop's "skipped, with reason" rows and the forum request for triggered / completed / published states point at the same fix.
- "Ask the assistant why last night's run did nothing" (Claude Code CLI) turns run history from a log the user must read into a question they can ask. That suits a chat-first product.
- Pulse's daily expiry and its reported retirement into Scheduled Tasks suggest a separate proactive feed did not hold its own against plain scheduled briefings. This is an inference from a weakly sourced retirement notice.

### Gaps

- No product page read offers per-task quiet hours or a cross-routine digest ("bundle everything into one 8am message").
- Claude chat/Cowork notification behaviour for scheduled runs is not documented on the page read.
- Pulse retirement date and rationale not confirmed from a primary page.

## 5. Lifecycle: pause, edit by chat, expiry, auto-disable, one-off versus recurring

### Takeaway

Pause/resume, run-now, edit-by-chat and a single Scheduled page are universal. Automatic pausing is common and under-explained: for inactivity (ChatGPT, Gemini), repeated failure or skipped runs (Perplexity, Devin), lost connection (Claude Code after 72 hours), or deleted parent chat (ChatGPT). One-off reminders are the same object as recurring tasks with a "run once" schedule that completes itself.

### Cited Findings

- ChatGPT: edit, pause, manage or delete from the task panel in its conversation or from Scheduled. Tasks "may pause if inactive, if they need action, or if their chat is archived or deleted". A "Never end" setting appears in a screenshot caption. (official) — [OpenAI help](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt)
- Gemini chat: edit by asking in the schedule's chat (applies to future occurrences) or in the form; "A schedule may be turned off automatically due to inactivity. You can turn it back on at any time." (official) — [Google support](https://support.google.com/gemini/answer/16316416)
- Gemini tasks: Scheduled page groups Active, Paused, Completed; completed schedules can only be deleted; deleting a task thread deletes its schedules; turning off task mode pauses all schedules. (official) — [Google support](https://support.google.com/gemini/answer/17094710)
- Perplexity: row actions are Run now, Pause, Edit, Pin, Delete; schedule or instructions can be changed by asking in the owning conversation. A run is skipped if out of credits; "After repeated skipped runs, the task pauses and stays paused after credits return." Repeated connector failures may pause the task. Docs recommend Pause over Delete. (official) — [Perplexity help](https://www.perplexity.ai/help-center/en/articles/11521526-perplexity-tasks)
- Claude Code `/loop`: recurring tasks expire 30 days after creation (7 days before v2.1.330); "This bounds how long a forgotten loop can run." One-shot tasks delete themselves after firing. (official) — [Claude Code docs](https://code.claude.com/docs/en/scheduled-tasks)
- Claude Code cloud: on/off switch pauses the schedule and keeps configuration; one-off runs turn themselves off and show as Completed, and can be re-armed with a new time. A paused subscription puts tasks on hold and the user must turn them back on. (official) — [Claude Code docs](https://code.claude.com/docs/en/routines)
- Claude Code Desktop: list, create, edit and pause by asking Claude ("pause my dependency-audit task"). A task can change its own schedule or prompt through an `update_scheduled_task` tool, with approval each time. The prompt lives in an editable `SKILL.md` file. "Manual" is a schedule option: a saved prompt run on demand. (official) — [Claude Code docs](https://code.claude.com/docs/en/desktop-scheduled-tasks)
- Devin: status Active, Paused or Error, where Error means consecutive failures; one-time schedules pause after running and are kept for audit; deleting a schedule keeps past sessions. (official) — [Devin docs](https://docs.devin.ai/product-guides/scheduled-sessions)
- Microsoft: the separate "active" (10) and "total" (50) counts imply paused or finished schedules are retained. (official) — [Microsoft Learn](https://learn.microsoft.com/copilot/microsoft-365/scheduled-prompts)
- OpenAI forum thread titles (2026-11): "Scheduled Tasks Pausing as its re-requesting approval"; earlier thread "Scheduled task paused automaticaly". (user reports, titles only) — [OpenAI community](https://community.openai.com/t/scheduled-tasks-are-breaking/1390827); [OpenAI community](https://community.openai.com/t/scheduled-task-paused-automaticaly/1363206)

### Inferences

- Auto-pause is a cost control for the vendor and a trust hazard for the user. Every product that auto-pauses makes resuming a one-tap action; fewer say that they notify at the moment of pausing. Perplexity's "stays paused after credits return" is the kind of behaviour that produces "it silently stopped" complaints unless announced.
- Expiry suits ephemeral loops (30 days for `/loop`) and is not applied to durable schedules. For a personal agent, an "is this still useful?" check after a period of unread results is gentler than silent inactivity pausing.
- Treating "Manual" as a schedule option means a routine is first a saved, named prompt and only optionally timed. That lets the same object serve reminders, recurring jobs and on-demand shortcuts.
- A routine editing its own schedule (monitor that stops when its end condition is met, task that backs off) exists in ChatGPT and Claude Desktop and is gated by approval in the latter.

### Gaps

- Exact inactivity thresholds for ChatGPT and Gemini auto-pause are not published on the pages read.
- Number of consecutive failures before Devin's Error state or Perplexity's pause is not stated.
- Whether any product notifies at the moment of auto-pause was not confirmed in the pages read.

## 6. Failure and trust: what users complain about

### Takeaway

Complaints cluster around silence: a run that did not happen, or happened and produced nothing, with a status that still looks fine. Late starts are designed in (jitter, windows, "may be delayed") and are documented more openly by developer tools than by consumer assistants. I found little quantified evidence; this section is anecdote plus vendor caveats.

### Cited Findings

- OpenAI forum (2026-08-28): tasks vanished, new tasks did not appear while old paused or deleted ones did, tasks did not run at the scheduled time or on "execute", and web and app showed different task data. (user report) — [OpenAI community](https://community.openai.com/t/scheduled-tasks-are-breaking/1390827)
- OpenAI forum (reported 2026-10-06): a recurring task logged a run with no result, and its next-run time changed without an edit; a one-time task with the same prompt worked. OpenAI support replied 2026-10-16 with hard refresh, re-login and clear site data. (user report and staff reply) — [OpenAI community](https://community.openai.com/t/scheduled-tasks-are-breaking/1390827)
- OpenAI forum thread title (2025-11): "GPT-5.1 - Scheduled tasks do not work at all"; (2025-06) tasks not performing in o3-pro. (titles only) — [OpenAI community](https://community.openai.com/t/gpt-5-1-scheduled-tasks-do-not-work-at-all/1368523)
- A search summary reports a user who found their task's conversation had switched to a lower-effort mode, with runs taking 5 to 12 seconds; after switching back runs took 90 to 223 seconds "and did real work again". The fetched thread did not contain this, so the source thread is unidentified. (snippet only, unverified)
- Tom's Guide hands-on headline: "I let ChatGPT Tasks schedule my day — and it was a trainwreck", with the tester noting ChatGPT failing to keep accurate real-world time. (press, snippet only, appears to date from the 2025 launch period) — [Tom's Guide](https://www.tomsguide.com/ai/i-let-chatgpt-task-schedule-a-me-time-hour-and-it-booked-me-for-a-dentist-appointment)
- Vendor blog listing ChatGPT failure modes: task missing, paused, runs without visible history, late, wrong day or time, success without notification, works manually but fails on schedule, connector unavailable, needs approval. The author sells a competing product and cites no threads. — [Carly blog](https://www.usecarly.com/blog/chatgpt-scheduled-tasks-not-working/)
- Official lateness statements: ChatGPT up to five minutes either side, and delays can postpone starts ([OpenAI help](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt)); Gemini task run times "are approximate" and high traffic can delay them ([Google support](https://support.google.com/gemini/answer/17094710)); Perplexity background tasks "may take a few minutes to start" ([Perplexity help](https://www.perplexity.ai/help-center/en/articles/11521526-perplexity-tasks)); Cursor/Grok Build scheduled runs can start late but never early ([docs](https://cursor.com/docs/cloud-agent/automations)); Claude Code `/loop` recurring tasks run up to 30 minutes late by deterministic jitter and one-shots on :00 or :30 up to 90 seconds early ([Claude Code docs](https://code.claude.com/docs/en/scheduled-tasks)); Claude Desktop adds a deterministic stagger of a few minutes ([Desktop docs](https://code.claude.com/docs/en/desktop-scheduled-tasks)).
- Missed runs, official: Claude `/loop` has no catch-up (fires once when idle, not once per missed interval). Claude Desktop checks the last seven days on wake and starts exactly one catch-up run for the most recent miss, warning that "A task scheduled for 9am might run at 11pm" and advising guardrails in the prompt. n8n's default is "Don't Run Missed Executions", with options for one catch-up and a grace period (default one minute). — [Claude Code docs](https://code.claude.com/docs/en/scheduled-tasks); [Desktop docs](https://code.claude.com/docs/en/desktop-scheduled-tasks); [n8n docs](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.scheduletrigger)
- Stale results, official: Gemini prepares responses up to an hour early, so "rapidly changing data such as stock prices won't be current on delivery". — [Google support](https://support.google.com/gemini/answer/16316416)
- Hallucinated or off-target content: OpenAI described Pulse as a preview that could miss the mark or suggest already-finished tasks. (help-page content seen as snippet) — [OpenAI help](https://help.openai.com/en/articles/12293630-chatgpt-pulse)
- Gemini: a Google Nest community post reports "I'm unable to schedule actions for a specific time" after moving to Gemini; a HubSpot community poster doubts Gemini does the actions as intended. (user reports, snippet only) — [Google Nest community](https://www.googlenestcommunity.com/t5/Home-Automation/Scheduling-turning-off-something-works-on-one-device-and-not-the-other/td-p/801671)
- Microsoft: a Tech Community thread titled "All scheduled prompts failing — 'couldn't be completed' error — Power Platform prov…" (title only); the legacy backend is being retired 2026-12-31 and users must recreate schedules by hand. — [Microsoft Tech Community](https://techcommunity.microsoft.com/discussions/microsoft365copilot/all-scheduled-prompts-failing-%E2%80%94-couldnt-be-completed-error-%E2%80%94-power-platform-prov/4516704); [Microsoft Learn](https://learn.microsoft.com/copilot/microsoft-365/scheduled-prompts)
- Runaway cost: Zapier has a help article on "unexpected activity usage" naming loops where an agent triggers a Zap that updates data the agent watches; Zapier emails at 80% and 100% of the activity limit and agents stop at the limit. (snippet only) — [Zapier help](https://help.zapier.com/hc/en-us/articles/45697420326285-Zapier-Agents-unexpected-activity-usage)
- n8n community: 15-minute schedule with intermittently skipped slots in queue mode; weekly 3 AM trigger firing at 7 PM due to worker timezone. (user reports, snippet only) — [n8n community](https://community.n8n.io/t/schedule-trigger-executing-at-wrong-time/20994)
- Home Assistant: default single mode silently drops a trigger that arrives during a run (logged as a warning), a known source of "automation did not fire" confusion; a core maintainer wrote "Why the default isn't your friend". (snippet only) — [frenck.dev](https://frenck.dev/automation-modes-in-home-assistant-why-the-default-isnt-your-friend/)

### Inferences

- The trust-breaking failure is not lateness but ambiguity: the user cannot tell "did not fire", "fired and found nothing", "fired and failed" and "fired, succeeded, notification lost" apart. Products that record each of these as a distinct, visible state (Claude Desktop skipped-with-reason, Claude Code "This didn't run" warnings with next step) pre-empt most forum complaints.
- Catch-up policy must be explicit. "One catch-up for the latest miss, discard the rest, and tell the user" (Claude Desktop, n8n option) is the defensible default for briefings; replaying every missed run is what causes duplicate-run complaints.
- I found no first-hand duplicate-run complaints for the assistant products in this pass. Duplicate or looping runs show up in workflow tools (Zapier loops), where triggers can feed themselves.
- Manual migration at a backend change (Microsoft) and schedules tied to a parent chat that can be deleted (ChatGPT, Gemini tasks) are avoidable ways to lose user automations.

### Gaps

- No Reddit or Hacker News threads were opened; the search engine returned forum and vendor pages only. Complaint evidence here is thin and skewed to OpenAI's own forum.
- No published reliability numbers (missed-run rate, median lateness) from any vendor.
- No user complaints found for Claude scheduled tasks, Perplexity Automations, Poke, Devin, Manus or Lindy in this pass; absence here reflects search coverage, not product quality.

## 7. Published numbers on limits, usage or cost

### Takeaway

Limits are published as small integers per plan; usage and reliability figures are not published at all. Cost models differ: plan quota (ChatGPT, Claude), credits per run (Perplexity, Manus), activities (Zapier), or personalised pricing (Poke).

### Cited Findings

- ChatGPT active tasks: 3 (Free, Go), 5 (Plus), 10 (Business, Edu), 15 (Pro, Enterprise). Event-triggered: 30 runs/hour and 720/day across tasks. Start tolerance ±5 minutes. Completed runs consume plan usage or workspace credits even with no update posted. — [OpenAI help](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt)
- Gemini: 10 active schedules in chat; task schedules 50 active (AI Pro/Ultra) or 10; 15 concurrent tasks. — [Google support](https://support.google.com/gemini/answer/16316416); [Google support](https://support.google.com/gemini/answer/17094710)
- Microsoft Copilot: 10 active, 50 total schedules per user. — [Microsoft Learn](https://learn.microsoft.com/copilot/microsoft-365/scheduled-prompts)
- Claude Code cloud: minimum interval 1 hour; 100 scheduled runs/hour per account; 30/hour per task for Run now and API fires; GitHub reconnect grace 72 hours. Runs draw down subscription usage like interactive sessions; with usage credits on, runs can continue on metered overage, otherwise they are rejected until the window resets. — [Claude Code docs](https://code.claude.com/docs/en/routines)
- Claude Code `/loop`: 50 tasks per session; 30-day expiry; jitter up to 30 minutes; `loop.md` truncated beyond 25,000 bytes. — [Claude Code docs](https://code.claude.com/docs/en/scheduled-tasks)
- Claude Desktop: catch-up look-back seven days, one catch-up run; schedule checked every minute. — [Claude Code docs](https://code.claude.com/docs/en/desktop-scheduled-tasks)
- Perplexity: minimum cadence 15 minutes; webhook 10 starts per rolling 60 seconds, 256 KiB body; runs paid from monthly Computer credits. — [Perplexity help](https://www.perplexity.ai/help-center/en/articles/11521526-perplexity-tasks)
- Poke: free to start; beta users negotiated roughly $10 to $30 per month (per Poke); real-time automations (every incoming email, flight check-ins) are what cost Poke money; sign-ups said to have grown tenfold in two months, user count undisclosed; "thousands" of recipes and automations created in recent weeks; about 10 employees; $300M post-money valuation. (press, 2026-04-08, company-supplied figures) — [TechCrunch](https://techcrunch.com/2026/04/08/poke-makes-ai-agents-as-easy-as-sending-a-text/)
- A search summary of a review states Cognition acquired Poke in 2026; the summary itself says this was not verified against a second source. Unconfirmed. (snippet only) — [The AI Agent Index](https://theaiagentindex.com/agents/poke)
- Apple approved Poke as the first third-party AI agent for Messages for Business (2026-06-04). (press, snippet only) — [AppleInsider](https://appleinsider.com/articles/26/06/04/first-ai-agent-for-messages-business-chat-approved-by-apple)
- IFTTT polling: hourly (Free), 15 minutes (Starter), 5 minutes (Pro). (snippet only) — [IFTTT help](https://help.ifttt.com/hc/en-us/articles/4412435510171)
- Manus website-builder schedules (a different feature from agent scheduled tasks): failed jobs retried up to 3 total attempts with exponential backoff; a translated page lists a 1-minute minimum and 5 schedules per app. (snippet only) — [Manus docs](https://manus.im/docs/website-builder/schedules)
- Home Assistant: `max` concurrent or queued runs defaults to 10. (snippet only) — [Home Assistant docs](https://home-assistant.io/docs/automation/modes)

### Inferences

- Caps of 3 to 15 active tasks on consumer plans mean vendors expect a handful of routines per person, not dozens. A personal agent serving one owner can afford a much higher or no cap, but a visible budget per routine is still useful against runaway loops.
- Charging for a run that posts nothing (ChatGPT) is the hidden cost of "only notify me if": the check itself is the expensive part. A cheap pre-check (condition on raw trigger data, small model) before the full run is the obvious mitigation and is what the Trigger / Condition / Prompt split permits.

### Gaps

- No vendor publishes adoption numbers for scheduled tasks (share of users, tasks per user, retention of tasks).
- No per-run cost figures found for any product.
- Lindy, Zapier Agents, n8n Cloud, Devin and Manus plan-level numbers for scheduled agents not retrieved.

## 8. Closing lists: UX patterns that reduce friction, and common failure complaints

### Takeaway

The lowest-friction design visible across products is: create by chat with a one-tap confirmation card showing the resolved absolute time; a test run that collects approvals; fresh run with a small per-routine memory; silent when nothing new; a history that distinguishes skipped, empty, failed and delivered; and loud, reversible auto-pause.

### Cited Findings

UX patterns that reduce friction, with the products that use them (sources as cited in sections 1 to 7):

1. Create in chat, confirm on a card with name, schedule and instructions, one button to accept — Claude chat/Cowork, Perplexity, Gemini, ChatGPT. [Claude support](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-cowork); [Perplexity help](https://www.perplexity.ai/help-center/en/articles/11521526-perplexity-tasks)
2. Form and chat both edit the same object; a single "Scheduled" page lists everything — ChatGPT, Gemini, Claude, Perplexity, Devin. [OpenAI help](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt)
3. Echo the resolved absolute timestamp, and say so when an interval was rounded — Claude Code `/schedule` and `/loop`. [Claude Code docs](https://code.claude.com/docs/en/routines)
4. "Schedule this" from an existing conversation, prompt pre-filled — Devin. [Devin docs](https://docs.devin.ai/product-guides/scheduled-sessions)
5. Fuzzy time windows (morning, evening, overnight) instead of exact times on lower tiers — ChatGPT Free, Gemini without subscription. [OpenAI help](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt); [Google support](https://support.google.com/gemini/answer/17094710)
6. Run now, to test before trusting — Claude (all surfaces), Perplexity, Gemini tasks. [Google support](https://support.google.com/gemini/answer/17094710)
7. First test run harvests "always allow" approvals, saved per task and revocable in one panel — Claude Code Desktop. [Claude Code docs](https://code.claude.com/docs/en/desktop-scheduled-tasks)
8. Per-action "ask for confirmation", holding side effects as drafts — Lindy (snippet only); pause-until-reviewed for writes — ChatGPT. [Lindy docs](https://docs.lindy.ai/testing/human-in-the-loop); [OpenAI help](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt)
9. Classifier-gated autonomy instead of a fixed permission mode, escalating to a prompt only after repeated blocks — Claude Code cloud. [Claude Code docs](https://code.claude.com/docs/en/routines)
10. Trigger / Condition / Prompt shown as three reviewable parts; any-of multiple triggers — ChatGPT event tasks, Cursor/Grok Build, Claude Code cloud, Home Assistant, Google Home. [OpenAI help](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt)
11. No notification when a run finds nothing new — Perplexity. [Perplexity help](https://www.perplexity.ai/help-center/en/articles/11521526-perplexity-tasks)
12. Per-schedule notify level with "on failure only" as default — Devin. [Devin docs](https://docs.devin.ai/product-guides/scheduled-sessions)
13. Monitors that end themselves when an end condition is met — ChatGPT; self-terminating self-paced loops — Claude Code `/loop`. [OpenAI help](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt); [Claude Code docs](https://code.claude.com/docs/en/scheduled-tasks)
14. Per-automation memory carried across fresh runs, visible and editable — Cursor/Grok Build. [docs](https://cursor.com/docs/cloud-agent/automations)
15. History that records skipped runs with the reason, and warnings that name the next step — Claude Code Desktop and cloud. [Claude Code docs](https://code.claude.com/docs/en/desktop-scheduled-tasks)
16. Ask the assistant why a run did nothing; it reads the run log and explains — Claude Code CLI. [Claude Code docs](https://code.claude.com/docs/en/routines)
17. One catch-up run for the latest miss, older misses discarded, user notified — Claude Code Desktop; configurable in n8n. [Claude Code docs](https://code.claude.com/docs/en/desktop-scheduled-tasks); [n8n docs](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.scheduletrigger)
18. Grace period before disabling on a lost connection (72 hours, self-resume on reconnect) — Claude Code cloud. [Claude Code docs](https://code.claude.com/docs/en/routines)
19. Automatic expiry for ephemeral loops so forgotten ones stop — Claude Code `/loop` (30 days). [Claude Code docs](https://code.claude.com/docs/en/scheduled-tasks)
20. "Manual" as a schedule option, so a routine is a saved prompt first — Claude Code Desktop, Claude Cowork. [Claude support](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-cowork)
21. Deterministic jitter that is documented, with the real next-run time shown — Claude Code. [Claude Code docs](https://code.claude.com/docs/en/scheduled-tasks)
22. Cost reminder at creation, before the first run — Perplexity. [Perplexity help](https://www.perplexity.ai/help-center/en/articles/11521526-perplexity-tasks)
23. Webhook payload treated as untrusted data that the prompt must opt in to — Claude Code cloud. [Claude Code docs](https://code.claude.com/docs/en/routines)
24. Delivery in the messaging thread the user already lives in; no app, no dashboard — Poke. [TechCrunch](https://techcrunch.com/2026/04/08/poke-makes-ai-agents-as-easy-as-sending-a-text/)
25. Shareable, one-click-install recipes — Poke; templates — Cursor/Grok Build. [TechCrunch](https://techcrunch.com/2026/04/08/poke-makes-ai-agents-as-easy-as-sending-a-text/)
26. Daily curation and thumbs feedback on a proactive briefing; content expires after a day — ChatGPT Pulse (2025; reported retired). [OpenAI launch post](https://openai.com/index/introducing-chatgpt-pulse/)
27. Ask-before-running by default for new automations, relaxed later by the user — iOS Shortcuts (snippet only). [Apple support](https://support.apple.com/guide/shortcuts/apd602971e63/ios)

Common failure complaints (user reports unless marked official):

1. Run logged but no visible result; status looks like success — ChatGPT. [OpenAI community](https://community.openai.com/t/scheduled-tasks-are-breaking/1390827)
2. Task did not run at its time, or not at all — ChatGPT; n8n queue mode. [OpenAI community](https://community.openai.com/t/scheduled-tasks-are-breaking/1390827); [n8n community](https://community.n8n.io/t/schedule-trigger-executing-at-wrong-time/20994)
3. Task paused itself (inactivity, re-requested approval, deleted chat, credits) — ChatGPT; documented as designed in Gemini and Perplexity (official). [OpenAI community](https://community.openai.com/t/scheduled-task-paused-automaticaly/1363206); [Perplexity help](https://www.perplexity.ai/help-center/en/articles/11521526-perplexity-tasks)
4. Tasks missing from the list, or web and app disagreeing — ChatGPT. [OpenAI community](https://community.openai.com/t/scheduled-tasks-are-breaking/1390827)
5. Next-run time changed without an edit — ChatGPT. [OpenAI community](https://community.openai.com/t/scheduled-tasks-are-breaking/1390827)
6. Wrong hour because of timezone — n8n; attributed to vague wording in ChatGPT (vendor blog). [n8n community](https://community.n8n.io/t/my-9-am-workflow-fired-at-1-am-the-schedule-trigger-timezone-gotcha-and-the-fix/322339); [Carly blog](https://www.usecarly.com/blog/chatgpt-scheduled-tasks-not-working/)
7. Late runs — acknowledged officially by ChatGPT, Gemini, Perplexity, Cursor/Grok Build and Claude Code (see section 6).
8. Stale data in results because the answer was prepared early — Gemini (official). [Google support](https://support.google.com/gemini/answer/16316416)
9. Works when run by hand, fails on schedule because the unattended run lacks a file, app or approval — ChatGPT (vendor blog; consistent with official limits). [Carly blog](https://www.usecarly.com/blog/chatgpt-scheduled-tasks-not-working/); [OpenAI help](https://help.openai.com/en/articles/10291617-tasks-in-chatgpt)
10. Run stalls waiting for an approval nobody sees — ChatGPT, Claude (official descriptions). [Claude Code docs](https://code.claude.com/docs/en/desktop-scheduled-tasks)
11. Notification on every run is annoying — iOS Shortcuts before 15.4 (snippet only). [MacRumors](https://www.macrumors.com/how-to/turn-off-notifications-automations-shortcuts)
12. Trigger silently dropped because a previous run was still going — Home Assistant default mode (snippet only). [frenck.dev](https://frenck.dev/automation-modes-in-home-assistant-why-the-default-isnt-your-friend/)
13. Runaway usage from self-triggering loops — Zapier Agents (official troubleshooting, snippet only). [Zapier help](https://help.zapier.com/hc/en-us/articles/45697420326285-Zapier-Agents-unexpected-activity-usage)
14. Schedules lost or needing manual re-creation at a platform migration — Microsoft Copilot (official). [Microsoft Learn](https://learn.microsoft.com/copilot/microsoft-365/scheduled-prompts)
15. Off-target or already-done suggestions in proactive briefings — ChatGPT Pulse (official caveat, snippet only). [OpenAI help](https://help.openai.com/en/articles/12293630-chatgpt-pulse)
16. "Succeeded" means the session ended, not that the work was done — Claude Code cloud (official caveat). [Claude Code docs](https://code.claude.com/docs/en/routines)

### Inferences

- For a single-owner personal agent on web and Android, the patterns with the best friction-to-effort ratio are 1, 3, 6, 7, 11, 15, 17 and 20. Together they cover create, trust, quiet delivery and audit without a dashboard-heavy UI.
- Most complaints (1 to 5, 9, 10) reduce to one design rule: every scheduled fire must leave a visible record with one of a small set of outcomes (delivered, nothing to report, skipped with reason, waiting on you, failed with reason), and any change of state the user did not make (auto-pause, rescheduling) must be announced.

### Gaps

- Pattern list is drawn from documentation, not from observed product use; some documented behaviours may differ in practice.
- Lindy, Zapier Agents, n8n agents, Manus and the Claude Agent SDK are under-covered; ChatGPT agent scheduling as a feature separate from Scheduled Tasks was not found as a distinct page.
