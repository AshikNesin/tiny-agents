# Open-source personal assistants: code and project primitives (state as of 2026-12-12)

Reading notes for the report writer:

- "Fetched 2026-12-12" means the live page was read on that date. The docs pages carry no version stamp, so they describe the then-current release, not a numbered one.
- Pages were read through a summarising fetch tool. Tool names, config keys and numbers below are as that tool reported them; the longest command lines were shortened by it. Re-open the source before quoting a command verbatim in a design doc.
- Coverage is uneven. OpenClaw, Hermes Agent and NanoClaw were read from primary sources. nanobot, PicoClaw, ZeroClaw, IronClaw, Letta Code, Goose and OpenHands rest on search snippets or third-party mirrors. Open Interpreter and Khoj were not researched at all (see Gaps).
- Name resolution: "hermis agent" = Hermes Agent by Nous Research (docs now redirect from hermes-agent.nousresearch.com to hermesagent.com). "openbot" is ambiguous; the candidates are listed in the first section.

## For each project: what is the primitive, what minimal inputs start coding work, and how many tool calls from "fix X in repo Y" to a PR?

### Takeaway

Nobody has one clean "project" primitive. OpenClaw and Hermes each carry two or three overlapping units (in-process sub-agent, external-harness session, durable board task), and the repo is attached as a plain `cwd`/worktree argument at spawn time, not as a first-class stored object. No project documents a tool-call count for issue-to-PR; the numbers below are my estimates.

### Cited Findings

**OpenClaw (formerly Clawdbot/Moltbot)**

- Unit 1, sub-agent: "background agent runs spawned from an existing agent run", each in its own session keyed `agent:<agentId>:subagent:<uuid>`. A sub-agent run ends but its session does not. — [OpenClaw docs: Sub-agents, fetched 2026-12-12](https://docs.openclaw.ai/tools/subagents)
- Unit 2, ACP session: an external coding harness run through an ACP backend plugin, keyed `agent:<agentId>:acp:<uuid>`. "The ACP runtime owns each session and its cancellation." — [OpenClaw docs: ACP agents](https://docs.openclaw.ai/tools/acp-agents)
- One tool starts both: `sessions_spawn`. Parameter names listed on the sub-agents page: `task`, `taskName`, `label`, `agentId`, `cwd`, `runtime`, `resumeSessionId`, `streamTo`, `model`, `runTimeoutSeconds`, `thinking`, `thread`, `mode`, `cleanup`, `expectsCompletionMessage`, `sandbox`, `context`, `projectId`, `projectGitUrl`, `visible`, `group`, `worktree`, `worktreeName`, `worktreeBaseRef`. Companion tools: `sessions_yield` and `subagents`. — [OpenClaw docs: Sub-agents](https://docs.openclaw.ai/tools/subagents)
- So the repo is attached per spawn, through `cwd`, `projectId`/`projectGitUrl` and `worktree`/`worktreeName`/`worktreeBaseRef`. The index page names these but does not define them. — [OpenClaw docs: Sub-agents](https://docs.openclaw.ai/tools/subagents)
- Persistent attachment exists only as a chat binding: `bindings[]` entries with `bindings[].type`, `bindings[].match`, `bindings[].agentId`, `bindings[].acp.mode`, `bindings[].acp.label`, `bindings[].acp.cwd`, `bindings[].acp.backend`. A session can be bound to the current conversation, to a thread, or persistently by config. Chat-side flags: `/acp spawn` with `--bind here|off` and `--thread auto|here|off`. — [OpenClaw docs: ACP agents](https://docs.openclaw.ai/tools/acp-agents)
- Unit 3, a CLI worker process started by the bundled `coding-agent` skill through the `bash` tool (`background:true`, `workdir:`) and watched with the `process` tool. The skill covers Codex, Claude Code and OpenCode and explicitly excludes simple edits, read-only lookups and ACP thread-bound work. — [openclaw/openclaw skills/coding-agent/SKILL.md, main branch, fetched 2026-12-12](https://raw.githubusercontent.com/openclaw/openclaw/main/skills/coding-agent/SKILL.md)
- OpenClaw removed its generic task layer: "The shared Tasks ledger, the TaskFlow orchestration API, and the TaskFlow Webhooks plugin have been removed." The page now says "Each runtime owns execution and completion" (sub-agents, ACP, Automations, Lobster). Inferred commitments were removed in v2026.8.1. — [OpenClaw docs: automation/tasks, fetched 2026-12-12](https://docs.openclaw.ai/automation/tasks)
- Usage guidance: use sub-agents for work that can run in parallel or would keep the parent's turn busy; the parent does sequential work and checks results itself; use a persistent visible session only when the user asks for a separate session or wants to steer it independently. — [OpenClaw docs: Sub-agents](https://docs.openclaw.ai/tools/subagents)

**Hermes Agent (Nous Research)**

- Unit 1, `delegate_task` child: a separate AIAgent instance with a fresh conversation, inherited toolsets and its own terminal session. Inputs: `goal` and `context` for one task, or `tasks` (list of `goal`, `context`, `output_schema`, `images`). Live control via `action` (`list`, `steer`, `stop`, `continue`), `subagent_id`, `message`. There is no model-facing `toolsets` or per-task model parameter. — [Hermes docs: Subagent delegation, fetched 2026-12-12](https://hermesagent.com/docs/user-guide/features/delegation)
- Unit 2, Kanban task: a row in `~/.hermes/kanban.db` with title, optional body, one assignee (a named agent profile) and a status of `triage`, `todo`, `ready`, `running`, `blocked`, `review`, `done` or `archived`. A Board is the hard isolation boundary; Links are `parent → child` dependencies; Comments are the inter-agent protocol. — [Hermes docs: Kanban, fetched 2026-12-12 (first 100k of 143k characters read)](https://hermesagent.com/docs/user-guide/features/kanban)
- Kanban is where Hermes attaches a repo. Task workspace is one of `scratch` (temp dir, deleted on completion, declared `artifacts` copied out first), `dir:<path>` (absolute, preserved) or `worktree` (git worktree under `.worktrees/<id>/`, preserved). — [Hermes docs: Kanban](https://hermesagent.com/docs/user-guide/features/kanban)
- `delegate_task` has an opt-in `delegation.worktree_isolation` (default `false`), and results can carry a `worktree` field. — [Hermes docs: Subagent delegation](https://hermesagent.com/docs/user-guide/features/delegation)
- Hermes's own stated rule for choosing: `delegate_task` when results stay in the parent's context; Kanban when work crosses agent boundaries, must survive restarts, or may need human input. — [Hermes docs: Kanban](https://hermesagent.com/docs/user-guide/features/kanban)
- Unit 3, an external CLI driven by a bundled skill (`claude-code`; the skill lists `codex`, `hermes-agent` and `opencode` as related skills). — [Hermes docs: bundled Claude Code skill, fetched 2026-12-12](https://hermesagent.com/docs/user-guide/skills/bundled/autonomous-ai-agents/autonomous-ai-agents-claude-code)

**"OpenBot" (ambiguous name; three candidates found, none researched beyond a search snippet)**

- meetopenbot/openbot: npm `openbot`, built on Melony, a terminal and browser assistant with a server and React UI that can chat, browse and manage files. — [github.com/meetopenbot/openbot](https://github.com/meetopenbot/openbot)
- CopilotKit/OpenBot: a self-hosted platform for "autonomous AI coworkers", each with an isolated computer environment (browser, files, approved tools); MIT; its blog claims 3,500+ GitHub stars at v0.0.5. — [CopilotKit blog](https://www.copilotkit.ai/blog/openbot-updates-v0.0.5); [README v1.0.0](https://raw.githubusercontent.com/CopilotKit/OpenBot/v1.0.0/README.md)
- openbot-ai on PyPI: a fork of nanobot. — [pypi.org/project/openbot-ai](https://pypi.org/project/openbot-ai/)

**NanoClaw**

- Routing is messaging group → agent group → session. Each agent group has its own instructions file, memory and mounts, with one container per session; per-group files live under `groups/<folder>/`. — [nanocoai/nanoclaw README, HEAD, fetched 2026-12-12](https://raw.githubusercontent.com/nanocoai/nanoclaw/HEAD/README.md)
- Agents "can only see what's explicitly mounted". The README does not say how a repo is mounted. — [NanoClaw README](https://raw.githubusercontent.com/nanocoai/nanoclaw/HEAD/README.md)
- The agent in the container is Claude via the Claude Agent SDK by default (so the chat agent already is a coding agent). Codex, Cursor and OpenCode are alternative providers added with `/add-<name>` skills, set per agent group. — [NanoClaw README](https://raw.githubusercontent.com/nanocoai/nanoclaw/HEAD/README.md)
- Agent swarms: one Claude agent orchestrating sub-agents, built on Claude Code's experimental agent teams, enabled by default in agent containers; `MAX_CONCURRENT_CONTAINERS` defaults to 5. — [NanoClaw docs: agent swarms (search snippet)](https://docs.nanoclaw.dev/features/agent-swarms)

**nanobot (HKUDS)**

- A `spawn` tool starts a background sub-agent with a separate, restricted tool registry: no `message` and no `spawn` tool, to stop recursion and intermediate user messages. One mirror shows `max_iterations = 15`. Source is a third-party docs mirror, not the official repo. — [Mintlify mirror: nanobot subagents](https://www.mintlify.com/HKUDS/nanobot/advanced/subagents); [Mintlify mirror: spawn tool](https://www.mintlify.com/HKUDS/nanobot/api/tools/spawn)

**PicoClaw, ZeroClaw, IronClaw**

- A comparison table kept by a competing project (ZeptoClaw), last updated 2026-02-26, lists PicoClaw with background `spawn` and a "Subagent manager", and ZeroClaw with neither. Stale and not neutral. — [zeptoclaw docs/COMPARISON.md](https://docs.rs/crate/zeptoclaw/latest/source/docs/COMPARISON.md)
- OpenClaw's acpx harness list includes `zeroclaw` and `pi`, so ZeroClaw can at least be driven as an ACP agent. — [OpenClaw docs: ACP setup](https://docs.openclaw.ai/tools/acp-agents-setup)
- IronClaw's feature-parity file tracks "Persistent ACP topic binding" against OpenClaw; this does not show IronClaw has it. — [nearai/ironclaw FEATURE_PARITY.md](https://raw.githubusercontent.com/nearai/ironclaw/main/FEATURE_PARITY.md)

**Letta Code**

- The main agent launches sub-agents with a `Task` tool; each is a new agent created as a subprocess of Letta Code. Seven built-in sub-agent types; custom ones are Markdown files, with project-level `.letta/agents/` overriding global `~/.letta/agents/`. — [Letta docs: subagents (search snippet)](https://docs.letta.com/letta-code/subagents)
- Remote Environments (announced 2026-03-04) separate where you talk to the agent from where it executes: laptop, ephemeral sandbox or remote VM. — [Letta blog: remote environments](https://letta.com/blog/remote-environments-for-letta-code)
- Channels (beta): Telegram, Slack, Discord and custom, all connected to the same agent and memory as the app and CLI. — [Letta docs: channels](https://docs.letta.com/letta-code/channels)

**OpenHands**

- Unit is a cloud "conversation". From Slack you mention `@openhands` and name a repo by short name or `owner/repo` (case-insensitive); one match starts the conversation at once, several matches produce a pick list. Follow-ups are thread replies that mention `@openhands`, and only the starter may continue. — [OpenHands docs: Slack installation](https://docs.openhands.dev/openhands/usage/cloud/slack-installation.md)

### Inferences

- Tool-call count, issue to PR (my estimate, not documented anywhere I found):
  - OpenClaw coding-agent skill: roughly 6 to 10 parent calls. Resolve repo and remote, fetch, create worktree, verify HEAD, write prompt file, launch `bash`, one or more `process` polls. The PR itself is opened by the worker, not the parent.
  - OpenClaw ACP: 1 call (`sessions_spawn` with `runtime:"acp"`, `cwd`, `task`) if the worker is told to open the PR, then one completion turn.
  - Hermes `delegate_task`: 1 call plus a completion turn, but the parent must put everything in `goal`/`context`.
  - OpenHands Slack: zero tool calls by a chat agent; one user message.
- OpenClaw deleting its shared Tasks ledger and TaskFlow is the strongest signal in this research: a generic cross-runtime task abstraction was tried at scale and withdrawn in favour of each runtime owning its own lifecycle. The docs page states the removal but gives no reason; the reason is my guess (duplicate state that drifted from the runtimes' own).
- `projectId`/`projectGitUrl` on `sessions_spawn` suggest OpenClaw is moving toward a named project, but I could not read their definitions.
- NanoClaw has the lowest ceremony for coding because the chat agent is Claude Code; the "project" is just a mounted folder on an agent group.

### Gaps

- The `sessions_spawn` reference page (parameter semantics, return shape, `maxSpawnDepth`, `maxChildrenPerAgent`, `maxConcurrent`) was not read: my guessed URL 404'd. Depth and concurrency numbers for OpenClaw are therefore missing.
- Open Interpreter and Khoj: not researched. I can say nothing sourced about either.
- Goose: only one blog snippet (see next section). No primitive names verified.
- Which "OpenBot" the user meant is unresolved; none of the three was read in depth.
- PicoClaw, ZeroClaw and IronClaw repos were not read directly.

## How do they delegate to external coding harnesses (CLI in PTY, ACP, HTTP API, MCP), and what are the documented pitfalls?

### Takeaway

There are three live patterns: a headless CLI run as a background process (simple, one-shot), a TUI driven through PTY or tmux (fragile, needed only for multi-turn), and ACP (structured, resumable, but fails hard on permission prompts). Both OpenClaw and Hermes now steer Claude Code to non-interactive print mode and reserve the terminal-scraping path for cases that need it.

### Cited Findings

**OpenClaw: CLI worker via the coding-agent skill** — all from [SKILL.md, main, fetched 2026-12-12](https://raw.githubusercontent.com/openclaw/openclaw/main/skills/coding-agent/SKILL.md)

- Always `background:true`. `pty:true` for Codex and OpenCode. Claude Code runs without a PTY: `claude --permission-mode bypassPermissions --print < "$PROMPT"`.
- Codex: `codex exec - < "$PROMPT"` with an env prefix that unsets `CODEX_API_KEY`, `CODEX_ACCESS_TOKEN` and `OPENAI_API_KEY` and sets a dedicated `CODEX_HOME` (`$HOME/.codex-coding-agent`, logged in once with `codex login --device-auth`), never the ambient `~/.codex`. OpenCode: `opencode run < "$PROMPT"`.
- The prompt is written to a `mktemp` file and piped on stdin because the notification block contains quotes and newlines.
- Codex needs a git repo, so scratch work runs `git init` in a throwaway directory.
- `process` actions: `list`, `poll`, `log`, `submit` (input plus Enter), `write` (raw stdin), `paste`, `kill`.
- Git preparation is done by the launcher, not the worker: resolve the canonical remote and default branch, `git fetch --prune`, branch from `<canonical>/<base>`, verify the worktree HEAD equals the fetched SHA, launch only inside the isolated worktree, and re-check `git merge-base --is-ancestor` before the final push. Never rebase, merge, reset or force-push an existing PR branch without explicit instruction.
- Classify the source ref as trusted or untrusted first. Contributor-controlled refs go only through an untrusted-PR sandbox workflow and never with a permission-bypassed worker.
- "If worker fails/hangs, respawn or ask; do not silently hand-code instead." Do not kill slow workers without cause. If the user named an agent, use that agent.
- An earlier release (2026.5.7) worded the PTY rule as: "Claude Code: use --print --permission-mode bypassPermissions (no PTY). Codex/Pi/OpenCode: pty:true required." Older copies say coding agents "need a pseudo-terminal (PTY) to work correctly. Without PTY, you'll get broken output, missing colors, or the agent may hang." — [openclaw@2026.5.7 SKILL.md on jsDelivr (search snippet)](https://cdn.jsdelivr.net/npm/openclaw@2026.5.7/skills/coding-agent/SKILL.md)

**OpenClaw: ACP via acpx**

- `@openclaw/acpx` is the official runtime plugin. ACP is "the external-harness path, not the default Codex path": a native Codex app-server plugin owns `/codex ...`, ACP owns `/acp ...` and `sessions_spawn({ runtime: "acp" })`. — [OpenClaw docs: ACP agents](https://docs.openclaw.ai/tools/acp-agents)
- ACP spawn parameters: `task`, `runtime`, `agentId`, `thread`, `mode`, `cwd`, `label`, `resumeSessionId`, `streamTo`, `model`, `thinking`. — [OpenClaw docs: ACP agents](https://docs.openclaw.ai/tools/acp-agents)
- Harness ids: `antigravity`, `claude`, `codex`, `copilot`, `cursor`, `droid`, `fast-agent`, `gemini`, `grok-build`, `iflow`, `kilocode`, `kimi`, `kiro`, `mcode`, `mux`, `opencode`, `openclaw`, `pi`, `pool`, `qoder`, `qwen`, `trae`, `zeroclaw`. — [OpenClaw docs: ACP setup, fetched 2026-12-12](https://docs.openclaw.ai/tools/acp-agents-setup)
- Config under `plugins.entries.acpx.config`: `permissionMode` (`approve-all` | `approve-reads` | `deny-all`; OpenClaw defaults to `approve-reads`), `nonInteractivePermissions` (`fail` default | `deny`), `timeoutSeconds` (default 120, startup and control operations only), `probeAgent`, `pluginToolsMcpBridge`, `openClawToolsMcpBridge` (exposes selected core tools, initially `cron`), `agents.<id>.command`/`.args`, `mcpServers`, `agentProcessEnvAllow`, `agentProcessEnvBlock`, `nativeAgents.<id>`. — [OpenClaw docs: ACP setup](https://docs.openclaw.ai/tools/acp-agents-setup)
- Documented pitfalls, same page:
  - ACP sessions have no TTY. With the default `fail`, a write or exec prompt aborts the session with `PermissionPromptUnavailableError` ("Permission prompt unavailable in non-interactive mode").
  - A failed startup health check makes the backend unavailable for ACP spawns Gateway-wide with no retry; run `/acp doctor`.
  - `sessions_spawn` takes no per-call timeout; use `agents.defaults.subagents.runTimeoutSeconds`.
  - Idle ACP processes stop after 15 minutes, and with more than four idle chats the oldest stops; chats reattach on the next message.
  - An MCP server named `openclaw` makes the turn fail until renamed. Blocking a provider key in env can stop an agent from starting. On Windows, agent processes keep running until the Gateway stops.
- A separate path, CLI backends (local Claude Code used as the model runtime), has no ACP controls and gets Gateway tools only through the MCP bridge. To let Codex or Claude Code act as an MCP client on existing channel conversations, the docs recommend `openclaw mcp serve` instead of ACP. — [OpenClaw docs: ACP agents](https://docs.openclaw.ai/tools/acp-agents)

**Hermes: CLI via skill, print mode first, tmux for multi-turn** — all from [bundled Claude Code skill, fetched 2026-12-12](https://hermesagent.com/docs/user-guide/skills/bundled/autonomous-ai-agents/autonomous-ai-agents-claude-code)

- Print mode is preferred: `claude -p "<task>" --allowedTools "Read,Edit" --max-turns 10` with `workdir` set. No PTY, no dialogs.
- Interactive mode runs the REPL in tmux, monitored with `tmux capture-pane -t <session> -p -S -50` and driven with `send-keys`. A `❯` prompt means waiting for input; `●` lines mean tools are running.
- Quoted pitfalls: "Interactive mode REQUIRES tmux"; "`--max-turns` is print-mode only"; "`--max-budget-usd` minimum is ~$0.05"; "Trust dialog only appears once per directory"; "Slash commands (like `/commit`) only work in interactive mode"; "`--bare` skips OAuth"; "`--json-schema` needs enough `--max-turns`". Background tmux sessions persist and must be killed.
- Permission dialogs: capture the pane and read the prompt before answering; do not send blind Enter on a timer. The workspace-trust default is "Yes", so Enter accepts; the `--dangerously-skip-permissions` dialog defaults to "No, exit" and needs Down then Enter.
- `--dangerously-skip-permissions` only when explicitly requested and only inside a container, VM or sandbox; the skill notes a git worktree isolates file edits only.
- Worktree and PR helpers: `claude -w <name>` (worktree under `.claude/worktrees/`, `--tmux` adds a session), `claude -p "..." --from-pr <number>`.

**Hermes and ACP**

- Hermes is an ACP server (`hermes acp`) for editors such as Zed, VS Code and JetBrains. That is the reverse direction: other clients drive Hermes. — [Hermes docs: ACP (search snippet)](https://hermes-agent.nousresearch.com/docs/user-guide/features/acp)
- The delegation page does not cover driving an external agent over ACP; it mentions "ACP cancel" only in passing. — [Hermes docs: Subagent delegation](https://hermesagent.com/docs/user-guide/features/delegation)

**Others**

- Goose: a 2026-05-05 blog describes subagents via `delegate`, async delegates that run in the background and are collected later, and orchestration over ACP providers so Goose can delegate to Claude Code, Codex and Amp. — [Goose blog: goose as conductor (search snippet)](https://goose-docs.ai/blog/2026/05/05/goose-as-conductor/)
- Goose's ACP provider spawns an ACP subprocess, buffers tool calls until terminal status, and turns ACP permission requests into Goose action-required messages unless Auto mode can answer. Third-party mirror. — [Greptile mirror: goose ACP protocol stack](https://www.greptile.com/grepository/aaif-goose/goose/docs/acp-protocol-stack)
- Letta Code: a 2026-03-16 post describes a built-in skill that invokes Claude Code or Codex as sub-agents with back-and-forth conversation. Page returned 403; snippet only. — [Letta blog: orchestrating coding agents](https://www.letta.com/blog/orchestrating-coding-agents/)
- ZeptoClaw release notes say ACP arrived in v0.8 to v0.9.2 (March to April 2026). — [zeptoclaw COMPARISON.md](https://docs.rs/crate/zeptoclaw/latest/source/docs/COMPARISON.md)

### Inferences

- The drift in both skills is the same: away from scraping a TUI and toward `--print`/`exec` with the prompt on stdin. The PTY path survives only where the CLI has no good headless mode or the caller wants multi-turn.
- ACP's real advantage over the CLI path is session identity (`resumeSessionId`, idle stop and reattach, thread binding). Its real cost is the permission model: with no TTY the choice is auto-approve everything, deny silently, or crash. OpenClaw's default (`approve-reads` + `fail`) means a default-configured coding task that writes files dies with `PermissionPromptUnavailableError`. That reading follows from the two documented defaults; I did not find a user report confirming it.
- Goose's design (ACP permission request becomes an "action required" message to the user) is the only one found that routes a harness prompt back to a human instead of choosing among approve, deny and crash.
- Isolating the worker's credentials (`CODEX_HOME`, env unset, `agentProcessEnvAllow`/`Block`) is treated as a first-class concern by OpenClaw; nothing comparable was found in the Hermes skill.

### Gaps

- No HTTP-API delegation pattern (for example calling a hosted coding-agent API) was found in any of these projects. I did not search for it specifically.
- The OpenClaw ACP troubleshooting and delivery sub-pages were not read. `AcpRuntimeError` causes are unknown.
- Hermes Codex and OpenCode skill pages were not read.
- Goose and Letta details are from snippets; exact tool and skill names unverified.

## How is async completion handled (push/announce back into chat, polling, heartbeats, cron)?

### Takeaway

The robust designs push: the runtime, not the model, records the terminal state durably and injects it as a new turn for the requester. The fragile designs rely on the worker remembering to send a message or on an in-memory event. OpenClaw runs both at once and its own skill tells workers not to trust heartbeats, system events or notify-on-exit.

### Cited Findings

**OpenClaw sub-agents and ACP** — from [OpenClaw docs: sub-agent announce, fetched 2026-12-12](https://docs.openclaw.ai/tools/subagents/announce.md) unless noted

- By default a sub-agent announces its result back to the requester for review. — [OpenClaw docs: Sub-agents](https://docs.openclaw.ai/tools/subagents)
- Delivery hands over the child's result and "does not ask the child to generate a separate announcement".
- Announce context: source (`subagent` or `cron`), child session key/id, type plus task label, status (`ok`, `error`, `timeout`, `unknown`, "not inferred from model text"), the child's latest visible assistant text, and a follow-up instruction to review, continue and report.
- A stats line carries runtime (for example `runtime 5m12s`), input/output/total tokens, estimated cost if model costs are configured, `sessionKey`, `sessionId` and the transcript path.
- Busy requester: the completion waits with `requesterDelivery.state: "waiting"` (plus `blockingRunId`) and becomes `"consumed"` when committed. "A result queued for a busy requester is not a delivery failure."
- If the completion turn cannot run, the child's end state is appended to requester history once: "There is no retry ladder, suspension or expiry." A committed result is never dispatched again.
- If the turn fails before starting, one failure notice goes to the channel; a turn that started and then failed gets neither notice nor resend.
- The requester may end its completion turn with `NO_REPLY` to stay silent. A child's own `NO_REPLY` does not count as a result and triggers missing-answer recovery.
- Child status values seen by the requester: `completed`, `failed: <error>`, `timed out`, `interrupted by Gateway restart`, `killed`, `waiting for instructions`.
- `expectsCompletionMessage: false` skips delivery. `completionTarget: "parent"` routes to a private parent turn.
- Hidden helpers report through the announce chain; `visible: true` sessions can use `message` and session tools themselves and receive background exec completion wakes. — [OpenClaw docs: Sub-agents](https://docs.openclaw.ai/tools/subagents)
- `agents.defaults.subagents.announceTimeoutMs` exists as a config key (value not read). — [OpenClaw docs: Sub-agents](https://docs.openclaw.ai/tools/subagents)

**OpenClaw CLI workers** — from [SKILL.md, main](https://raw.githubusercontent.com/openclaw/openclaw/main/skills/coding-agent/SKILL.md)

- The parent must capture a real notification route before spawning. The worker itself sends exactly one completion or failure message with `openclaw message send --channel <channel> --target '<target>' --message '<brief result>'` (adding `--account`, `--reply-to`, `--thread-id` only when present).
- Heartbeats, system events and notify-on-exit are not to be relied on; `openclaw system event` is explicitly prohibited. If no trustworthy route exists the parent must say auto-notification is unavailable.
- Parent reports start, location and `sessionId`, then updates only on milestones, worker questions, errors, required user action or completion.

**OpenClaw scheduling**

- Automations is the built-in scheduler (one-shot `--at`, intervals, cron expressions, inbound webhooks), delivering to a chat channel or webhook, with `activeHours`, `idleOnly` and a `NO_REPLY` convention. Heartbeat monitors are being migrated into ordinary automation jobs. — [OpenClaw docs: automation/tasks](https://docs.openclaw.ai/automation/tasks)

**Hermes**

- Top-level `delegate_task` calls in a session that can receive a later message run in the background: Hermes returns a handle at once and posts the result later. Calls block instead in one-shot runs, cron jobs, Kanban workers, stateless API requests, inline gateway chats, or when the background pool is full. `delegation.gateway_mode` is `auto`, `inline` or `background`. — [Hermes docs: Subagent delegation](https://hermesagent.com/docs/user-guide/features/delegation)
- With `delegation.independent_completions: true` every task needs a `group`, and tasks sharing a group return one consolidated message. Each independent-completion unit wakes the orchestrator for a new turn. — [Hermes docs: Subagent delegation](https://hermesagent.com/docs/user-guide/features/delegation)
- Stall monitor: children frozen 450 s while idle or 1200 s inside a tool are interrupted, with a 120 s grace period. `child_timeout_seconds` (default 0) is an inactivity cap, not a total-runtime cap. — [Hermes docs: Subagent delegation](https://hermesagent.com/docs/user-guide/features/delegation)
- Stated limit: "Delegation is not durable execution." Background children end when the owning session ends or resets; restarts do not resume children unless `auto_resume` is on (default `false`; `auto_resume_deadline_minutes` 360, `resumable_ttl_hours` 48, `max_resumable` 32). — [Hermes docs: Subagent delegation](https://hermesagent.com/docs/user-guide/features/delegation)
- Kanban: a task created from a gateway chat with `/kanban create` is auto-subscribed to its terminal events (`completed`, `blocked`, `gave_up`, `crashed`, `timed_out`) and the originating chat gets a message for each (`kanban.auto_subscribe_on_create`, default true). — [Hermes docs: Kanban](https://hermesagent.com/docs/user-guide/features/kanban)
- Kanban dispatcher ticks every 60 s inside the gateway, reclaims stale or crashed claims, promotes ready tasks, claims atomically and spawns `hermes -p <assignee>`. After `kanban.failure_limit` (default 2) consecutive spawn failures the task is auto-blocked. — [Hermes docs: Kanban](https://hermesagent.com/docs/user-guide/features/kanban)
- Workers must end through a tool (`kanban_complete`, `kanban_block`, `kanban_request_review`, ...). Exiting 0 while still `running` is recorded as a `protocol_violation`. Exit code `75` means rate-limited and requeued without counting as a failure; `78` means a terminal provider error that blocks the card. `kanban_heartbeat` exists for liveness. — [Hermes docs: Kanban](https://hermesagent.com/docs/user-guide/features/kanban)
- Kanban has a "PR completion gate" that covers GitHub.com only (not GitHub Enterprise). The mechanism was not in the part of the page I read. — [Hermes docs: Kanban](https://hermesagent.com/docs/user-guide/features/kanban)

**Others**

- NanoClaw: per session, two SQLite files (`inbound.db`, `outbound.db`), each with exactly one writer; the host polls `outbound.db` and delivers through the channel adapter. A host sweep every 60 s handles stale detection, due-message wakes and recurrence. Scheduled tasks can have script gates that skip waking the agent when there is no work. — [NanoClaw README](https://raw.githubusercontent.com/nanocoai/nanoclaw/HEAD/README.md)
- nanobot: the sub-agent result is announced to the main agent over the message bus (`_announce_result` in `nanobot/agent/subagent.py`, per a docs mirror). — [Mintlify mirror: nanobot subagents](https://www.mintlify.com/HKUDS/nanobot/advanced/subagents)

### Inferences

- OpenClaw's announce design is the most complete specification found: status comes from the runtime rather than from model text, there is one durable delivery with no retry ladder, and the requester can stay silent. It is directly reusable as a contract.
- The coding-agent skill making the worker call `openclaw message send` is a workaround for the CLI path having no runtime-owned completion. It trades one unreliability (missed exit wake) for another (the worker forgets, or sends a message with no parent review). The skill's explicit ban on `openclaw system event` implies an earlier version used it and it proved unreliable; I did not verify the earlier wording in this session.
- Hermes's exit-code and `protocol_violation` contract is a cheap way to tell "worker finished" from "worker process ended"; those are different events and most bugs live in the gap.
- Polling by the parent model is the pattern everyone is moving away from. Both projects tell the parent to stop and wait for a push.

### Gaps

- OpenClaw ACP "delivery" sub-page not read, so whether ACP completion uses exactly the same announce path as sub-agents is unconfirmed.
- Thread-bound session behaviour on completion (does the result land in the thread or the parent channel) not verified beyond the existence of `thread` and `--thread auto|here|off`.
- No completion data for Goose, Letta Code, OpenHands, PicoClaw, ZeroClaw, IronClaw.

## What token-efficiency techniques do they use?

### Takeaway

The universal technique is context isolation with a summary-only return, usually paired with a cheaper model for children. Beyond that, the techniques are bounds on what flows back and keeping tool schemas out of sessions that do not need them.

### Cited Findings

- Hermes: only the child's final summary enters the parent's context. Children start with no parent history; the first user message is `context` then `goal`. — [Hermes docs: Subagent delegation](https://hermesagent.com/docs/user-guide/features/delegation)
- Hermes: `output_schema` per task gives a validated structured result (`schema_valid`, `schema_errors`), tolerant of prose or fences around valid JSON. — [Hermes docs: Subagent delegation](https://hermesagent.com/docs/user-guide/features/delegation)
- Hermes: `delegation.model` pins a cheaper model for all children; the docs say children usually account for most of a batch's tokens. `delegation.compression_threshold_tokens` exists (default 0, off). — [Hermes docs: Subagent delegation](https://hermesagent.com/docs/user-guide/features/delegation)
- Hermes: cost warning that depth 3 with 3 concurrent children per level can reach 27 leaf agents; `max_spawn_depth` defaults to 1, `max_concurrent_children` to 10, `oneshot_max_children` to 2. — [Hermes docs: Subagent delegation](https://hermesagent.com/docs/user-guide/features/delegation)
- Hermes: project context files (`.hermes.md`, AGENTS.md, CLAUDE.md, `.cursorrules`) are embedded in the child's system prompt, each capped at `context_file_max_chars` or 20,000 characters. — [Hermes docs: Subagent delegation](https://hermesagent.com/docs/user-guide/features/delegation)
- Hermes: normal chat sessions carry no `kanban_*` schema unless the `kanban` toolset is enabled; workers get it through the `HERMES_KANBAN_TASK` env var. — [Hermes docs: Kanban](https://hermesagent.com/docs/user-guide/features/kanban)
- Hermes Claude Code skill: `--max-turns` (about 5 to 10), `--max-budget-usd`, `--effort low`, `--model haiku`, `--allowedTools` restriction (for example `Read` only for reviews), `--bare` and `--no-session-persistence` in CI; `/compact` or `/clear` above roughly 70 to 85% context. — [Hermes bundled Claude Code skill](https://hermesagent.com/docs/user-guide/skills/bundled/autonomous-ai-agents/autonomous-ai-agents-claude-code)
- OpenClaw: each sub-agent has its own context and token usage; the docs suggest `agents.defaults.subagents.model` for a cheaper child model. — [OpenClaw docs: Sub-agents](https://docs.openclaw.ai/tools/subagents)
- OpenClaw: hard caps on what returns. Completion findings share a 160,000-character cap; requester history entries allow 8,000 characters per child and 32,000 per entry; `sessions_history` truncates text blocks at 4,000 characters and caps returned messages at 80 KB. — [OpenClaw docs: sub-agent announce](https://docs.openclaw.ai/tools/subagents/announce.md)
- OpenClaw: `context: "fork"` gives the child the requester's transcript (the default for thread-bound sessions); otherwise the child gets only the task. — [OpenClaw docs: Sub-agents](https://docs.openclaw.ai/tools/subagents)
- OpenClaw: sub-agents do not get session or message tools by default. — [OpenClaw docs: Sub-agents](https://docs.openclaw.ai/tools/subagents)
- OpenClaw coding-agent skill: update the user only at milestones, questions, errors or completion. — [SKILL.md](https://raw.githubusercontent.com/openclaw/openclaw/main/skills/coding-agent/SKILL.md)
- NanoClaw: script gates on scheduled tasks skip waking the agent when there is no work. — [NanoClaw README](https://raw.githubusercontent.com/nanocoai/nanoclaw/HEAD/README.md)
- nanobot: sub-agent loop capped at `max_iterations = 15` with a reduced tool registry (mirror, unverified against repo). — [Mintlify mirror: nanobot subagents](https://www.mintlify.com/HKUDS/nanobot/advanced/subagents)

### Inferences

- The cheapest design per coding task is the one where the chat model spends one call to hand off and one turn to read a bounded result. Everything the parent does in between (polling logs, reading diffs) is pure overhead that the external harness has already paid for.
- Coding-harness instructions live in skills in both big projects, so their cost is paid only when the skill loads. That is lazy loading in effect, though neither page describes it in those words.
- Forking the parent transcript into a child (`context: "fork"`) is the opposite of token efficiency; OpenClaw makes it the default only for thread-bound sessions, where continuity matters more.

### Gaps

- No tool-search or deferred-tool-schema mechanism was found in the pages read. I did not look for one specifically, so absence is not established.
- No measured token figures (per task, per delegation) from any maintainer.

## What do users and maintainers complain about regarding coding from these bots?

### Takeaway

The verified complaints are about silence and cost: a finished child whose completion never arrives while everything looks healthy, and token spend that makes a general assistant a poor wrapper around a coding agent. The evidence is thin; I found few primary issue threads.

### Cited Findings

- OpenClaw issue #54690 (fixed by PR #54701): the `streamTo:"parent"` relay listened on an in-memory event bus. When the child resumed on a different gateway process, `completed` was written to persisted state but the lifecycle event fired on the other process's bus. The parent waited for hours while the relay kept emitting "still waiting" notices. The fix polls the child's persisted state and ignores a stale `idle` until `running` has been seen. Author's lesson: "in-memory event buses don't survive process boundaries." — [DEV: When your sub-agent finishes but nobody hears it](https://dev.to/oolongtea2026/when-your-sub-agent-finishes-but-nobody-hears-it-3b0l)
- A second post says `delivered: true` can mislead: it means the announce agent ran without throwing, not that a message reached the chat. Third-party, not checked against an issue. — [DEV: OpenClaw troubleshooting, silent delivery failures](https://dev.to/arezvov/openclaw-troubleshooting-no-reply-from-agent-workflowautomd-and-silent-delivery-failures-9jn)
- Maintainer-side evidence in the skill itself: the rule "do not silently hand-code instead" when a worker fails or hangs, the ban on relying on heartbeats, system events and notify-on-exit, and the ban on running workers in the user's main checkout. Each rule reads as a response to something that went wrong. — [SKILL.md](https://raw.githubusercontent.com/openclaw/openclaw/main/skills/coding-agent/SKILL.md)
- Cost: a critic quoted by Zvi Mowshowitz argues Clawdbot is token inefficient and insecure, and that what you most want from it you can do with Claude Code or Codex directly. — [Zvi: Unless that claw is the famous OpenClaw](https://thezvi.substack.com/p/unless-that-claw-is-the-famous-openclaw)
- Cost anecdotes: "Burned $250 in tokens on Day 1" with Claude as the default for everything. Anecdotal. — [Product Hunt thread](https://www.producthunt.com/p/vibecoding/burned-250-in-tokens-on-day-1-with-openclaw)
- A DEV post lists runaway loops, over-eager sub-agent spawning and expensive default models as the common cost failures. Blog, not a primary source. — [DEV: reality check post](https://dev.to/thegdsks/i-tried-the-free-ai-agent-with-124k-github-stars-heres-my-500-reality-check-2885)
- An early Clawdbot HN thread has commenters asking whether Anthropic's terms allow using a Claude Code subscription through other tools, with a secondhand report of suspended accounts. Unverified. — [HN item 46760237](https://news.ycombinator.com/item?id=46760237)
- Hermes's own documented limitations double as a complaint list: children cannot ask the user questions; approval requests from background children are refused on channels that cannot show prompts; children die with the session; interrupted children may be recorded as `unknown`. — [Hermes docs: Subagent delegation](https://hermesagent.com/docs/user-guide/features/delegation)
- OpenHands Cloud issue #612: the Slack repo picker lists a repo twice when the GitHub App is limited to one repo. Minor. — [OpenHands-Cloud issue #612 (mirror)](https://github.yxlr123.workers.dev/All-Hands-AI/OpenHands-Cloud/issues/612)

### Inferences

- The worst failure mode is not a crash but a healthy-looking wait. Any design should make "child finished" a durable fact that is read on a timer as a fallback, not only an event.
- The subscription-terms question matters for any bot that drives Claude Code under a user's login; it is unresolved in what I read and should be checked against current Anthropic terms before depending on it.

### Gaps

- I found no GitHub issue about ACP sessions stuck on a permission prompt, and no Reddit thread was read. The HN search returned no thread specifically about coding from chat.
- Issue #52452 was cited by a search summary for a similar lost-completion problem; I did not open it and cannot confirm what it covers.
- No complaints gathered for Hermes from users (only its own docs), nor for NanoClaw, nanobot, Goose or Letta Code.

## What ideas are clearly worth stealing, and what looks like a mistake?

### Takeaway

Steal the runtime-owned completion contract, the launcher-owned worktree, the print-mode-first rule and the terminal-state protocol for workers. Avoid a generic task ledger layered over runtimes, worker-sent completion messages, in-memory completion events and TUI scraping as the default path.

### Cited Findings

Worth stealing (each is documented behaviour; the judgement that it is good is mine):

- Completion status set by the runtime, "not inferred from model text", delivered once into a new requester turn with a bounded result and a stats line. — [OpenClaw docs: sub-agent announce](https://docs.openclaw.ai/tools/subagents/announce.md)
- The requester can answer a completion with `NO_REPLY` so not every finished child produces chat noise. — [OpenClaw docs: sub-agent announce](https://docs.openclaw.ai/tools/subagents/announce.md)
- One spawn tool for both in-process sub-agents and external harnesses, switched by `runtime`. — [OpenClaw docs: ACP agents](https://docs.openclaw.ai/tools/acp-agents)
- The launcher, not the worker, creates and verifies the worktree, and re-checks ancestry before push. — [SKILL.md](https://raw.githubusercontent.com/openclaw/openclaw/main/skills/coding-agent/SKILL.md)
- Trusted versus untrusted ref classification before any checkout, with permission-bypassed workers barred from untrusted refs. — [SKILL.md](https://raw.githubusercontent.com/openclaw/openclaw/main/skills/coding-agent/SKILL.md)
- Dedicated credential home and scrubbed env for the worker. — [SKILL.md](https://raw.githubusercontent.com/openclaw/openclaw/main/skills/coding-agent/SKILL.md); [OpenClaw docs: ACP setup](https://docs.openclaw.ai/tools/acp-agents-setup)
- Print mode first, tmux only for multi-turn; read a permission prompt before answering it. — [Hermes bundled Claude Code skill](https://hermesagent.com/docs/user-guide/skills/bundled/autonomous-ai-agents/autonomous-ai-agents-claude-code)
- Three workspace kinds with explicit lifetimes (`scratch` deleted, `dir:<path>` and `worktree` preserved). — [Hermes docs: Kanban](https://hermesagent.com/docs/user-guide/features/kanban)
- Worker protocol: must end through a tool; exit 0 without it is a `protocol_violation`; distinct exit codes for rate limit (`75`, requeue) and terminal provider error (`78`, block). — [Hermes docs: Kanban](https://hermesagent.com/docs/user-guide/features/kanban)
- Auto-subscribing the originating chat to a task's terminal events at creation. — [Hermes docs: Kanban](https://hermesagent.com/docs/user-guide/features/kanban)
- `output_schema` on a delegated task. — [Hermes docs: Subagent delegation](https://hermesagent.com/docs/user-guide/features/delegation)
- Inactivity timeout and stall monitor instead of a total-runtime cap. — [Hermes docs: Subagent delegation](https://hermesagent.com/docs/user-guide/features/delegation)
- Worker tools that run in the agent process, not shelled out, so they work on remote terminal backends and avoid shell quoting. — [Hermes docs: Kanban](https://hermesagent.com/docs/user-guide/features/kanban)
- One writer per SQLite file as the host-to-container channel, with no IPC or stdin piping. — [NanoClaw README](https://raw.githubusercontent.com/nanocoai/nanoclaw/HEAD/README.md)
- Routing a harness permission request to the user as an action-required message. — [Greptile mirror: goose ACP protocol stack](https://www.greptile.com/grepository/aaif-goose/goose/docs/acp-protocol-stack)
- Repo named in the user's message, fuzzy-matched, with a pick list only on ambiguity. — [OpenHands docs: Slack installation](https://docs.openhands.dev/openhands/usage/cloud/slack-installation.md)

Looks like a mistake (documented as removed, banned or failed):

- A shared Tasks ledger and TaskFlow API over all runtimes: removed by OpenClaw. — [OpenClaw docs: automation/tasks](https://docs.openclaw.ai/automation/tasks)
- Completion carried only by an in-memory event bus: caused hours-long silent waits. — [DEV: issue #54690 write-up](https://dev.to/oolongtea2026/when-your-sub-agent-finishes-but-nobody-hears-it-3b0l)
- Relying on heartbeats, system events or notify-on-exit for worker completion: banned in OpenClaw's own skill. — [SKILL.md](https://raw.githubusercontent.com/openclaw/openclaw/main/skills/coding-agent/SKILL.md)
- Defaulting non-interactive permission handling to crash (`nonInteractivePermissions: fail` with `permissionMode: approve-reads`). — [OpenClaw docs: ACP setup](https://docs.openclaw.ai/tools/acp-agents-setup)
- Background delegation that is not durable and dies with the session, needing a second system (Kanban) for durable work. — [Hermes docs: Subagent delegation](https://hermesagent.com/docs/user-guide/features/delegation)
- No per-call timeout on `sessions_spawn`; only a global default. — [OpenClaw docs: ACP setup](https://docs.openclaw.ai/tools/acp-agents-setup)

### Inferences

- Both large projects ended up with several overlapping ways to run coding work (OpenClaw: CLI skill, ACP, native Codex plugin, CLI backend, `openclaw mcp serve`; Hermes: `delegate_task`, Kanban, CLI skills). The overlap itself is the cautionary tale: the parent model must choose, and the skill text spends many rules on which path not to use.
- A small design that fits the evidence: one spawn call taking (repo or project, task, harness), a launcher-owned worktree, a runtime-owned durable terminal state with a timer fallback, one bounded completion turn, and a documented answer for permission prompts. This is my synthesis, not something any one project ships.
- The worker-sends-its-own-message pattern skips the parent's review turn, so the user gets the worker's unreviewed claim of success. OpenClaw's sub-agent announce path does the opposite (instruction to "review the result"). The second is the better default for code.

### Gaps

- No maintainer-written rationale was found for removing the Tasks ledger or for the ACP permission defaults; the "mistake" label on those rests on the removal and on my reading of the defaults.
- I could not compare real-world reliability of ACP against the CLI path: no data found.
- Open Interpreter, Khoj, and in-depth Goose, Letta Code, OpenHands, PicoClaw, ZeroClaw, IronClaw primitives remain to be researched before any claim that this survey is complete.
