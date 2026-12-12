# External coding-agent harness remote-control APIs and protocols (state as of 2026-12-12)

Reading notes for the report writer:

- Everything below was fetched on 2026-12-12. Doc pages were read through a summarising fetch tool, so quoted identifiers are as that tool reported them; long pages were truncated (noted per item). T3 Code and Shelley were additionally read from source: `pingdotgg/t3code` at commit `8d6879c` (2026-12-12) and `boldsoftware/shelley` at commit `ade8022` (2026-12-12).
- "Unverified" means I did not see it in a primary source during this pass. Nothing here was tested against a live service.
- Several products have changed names/hosts since mid-2026: Amp's docs are now under `ampcode.com/docs/*` (cloud sandboxes are "orbs"), OpenAI's Codex docs redirect to `learn.chatgpt.com/docs/*`, Factory's to `docs.factory.com`, and `cursor.com/docs/cloud-agent/...` redirects to `docs.grok.com/build/...` where the product is called "Grok Build" while the API host is still `api.cursor.com`.

## Per-harness remote-control surface: start, follow-up, observe, result, cancel, auth

### Takeaway

Every harness has "create a unit of work with a prompt", "send another message to it", and "read its state"; they differ on where code runs (vendor cloud vs. your machine), on whether completion is pushed, and on whether a repo is a first-class input. The three priority harnesses all have a real programmatic surface today: Amp has a REST API (`/api/v2/threads`) plus CLI/SDK with a cloud executor; T3 Code exposes an OAuth MCP server (`/mcp`) with `t3_thread_*` tools and webhooks; Shelley has an undocumented-as-stable HTTP API on the VM plus a `shelley client` CLI.

### Cited Findings

#### Amp (unit of work: **thread**, id `T-…`)

- Execution locations: local CLI process by default; `executor: "orb"` runs in an Amp cloud sandbox ("orbs are cloud sandboxes where Amp agents work without using your computer"); `executor: "runner"` runs on a machine where you run `amp --no-tui` as a runner. "Remote executors need an `AMP_API_KEY`." — [Amp SDK docs](https://ampcode.com/docs/sdk), [Orbs](https://ampcode.com/docs/orbs), [Runners](https://ampcode.com/docs/cli/runners)
- (a) Start, REST: base URL `https://ampcode.com/api/v2`. `POST /threads` "Create a thread and send its first message"; body `message` (required), optional `project` (UUID or `namespace/name`), `model`, `reasoningEffort`, `speed`, `visibility`, `title`, `labels` (max 20), `orbProvider`, `orbSize`, `spaceID`, `orbSandbox`. Response 201 `thread` with `id`, `url`, `model`. "The response returns once the thread is accepted; the agent keeps working after it." No repo field: the project determines the repository; omitting `project` starts a projectless orb. M2M clients cannot create threads. — [Amp external API](https://ampcode.com/api/external)
- (a) Start, CLI: `amp -x "<prompt>"` (`--execute`) runs a prompt and exits; `amp -ox "<prompt>"` runs it in an orb and, without `--stream-json`, "exits with status 0 once the orb thread starts"; `--executor runner:<id>` starts on a runner; `--orb-size` picks compute. — [Execute mode](https://ampcode.com/docs/cli/execute-mode), [Orbs](https://ampcode.com/docs/orbs)
- (a) Start, SDK: npm `@ampcode/sdk`, functions `execute()` and `createUserMessage()`; options include `cwd`, `continue`, `mcpConfig`, `visibility` (`workspace` default, `private`, `unlisted`, `group`), `mode`, `model`, `effort`, `labels`, `title`, `executor`, `runnerId`, `runnerDir`. — [Amp SDK docs](https://ampcode.com/docs/sdk)
- (b) Follow-up: `POST /threads/{threadID}/messages` with `message`, optional `messageID` (`M-` + 22 chars, idempotency key) and `steer` (boolean); returns 202. "Only the token owner's own orb threads and Spaces accept messages." If busy, the message is queued unless `steer` is true. CLI: `amp threads continue T-… -ox '…'` "sends one message to an orb thread without attaching"; SDK: `continue: true` or `continue: 'T-abc123-def456'`. — [Amp external API](https://ampcode.com/api/external), [Threads](https://ampcode.com/docs/threads), [Amp SDK docs](https://ampcode.com/docs/sdk)
- (c) Observe: REST is poll: "poll `GET /threads/{threadID}/metadata` until `agentState.state` is `idle`, then read `GET /threads/{threadID}/messages`". `agentState.state` values: `working`, `idle`, `awaiting_approval`, `error`; it "can trail the agent by about 10 seconds." An experimental SSE `GET /workspace/threads/events` streams thread-list changes (heartbeat every 15 s, server closes each stream after ~60 s). — [Amp external API](https://ampcode.com/api/external)
- (c) Observe, CLI stream: `--stream-json` (requires `--execute`) emits `system`/`init` (with `session_id`, `cwd`, `tools`), `assistant`, `user`, and a final `result` (`subtype: "success"`, `duration_ms`, `is_error`, `num_turns`, `result`, `session_id`). "The `result` message is the only signal that the run is over." `--stream-json-input` reads user messages from stdin (`steer: true` supported). — [Streaming JSON](https://ampcode.com/docs/cli/streaming-json)
- (c) Push into Amp: webhooks exist only as inbound triggers created inside an orb thread by a plugin (`amp.createWebhook({ key, headers, handler })` returns a URL accepting POST; 1 MB body, 30 s handler, "Treat the webhook URL as a password"). No outbound completion webhook is documented. — [Automations & Webhooks](https://ampcode.com/docs/orbs/automations)
- (d) Result: thread messages via `GET /threads/{threadID}/messages`; thread as Markdown by appending `.md` to the thread URL or `amp threads markdown T-…` / `amp threads export T-…`; code via `amp sync <thread>` (live mirror into a local checkout) or `amp sync --apply <thread>` (one-time copy; includes commits the orb has not pushed). Agent commits carry an `Amp-Thread-ID` trailer. — [Threads](https://ampcode.com/docs/threads), [Orbs](https://ampcode.com/docs/orbs)
- (e) Cancel: SDK takes an `AbortSignal` as `signal`. The visible part of the REST reference has no cancel/stop endpoint; only `DELETE /threads/{threadID}` (M2M) and `amp threads archive`. CLI exit code 1 on SIGINT/SIGTERM. — [Amp SDK docs](https://ampcode.com/docs/sdk), [Amp external API](https://ampcode.com/api/external), [Execute mode](https://ampcode.com/docs/cli/execute-mode)
- (f) Auth: CLI/SDK use `AMP_API_KEY` with an access token starting `sgamp_` ("The CLI rejects the short-lived session token that `amp login` stores"); service-account keys run pipelines as the workspace. REST accepts M2M OAuth client-credentials, "Sign in with Amp" OAuth, or a Personal Access Token as `Authorization: Bearer`, each operation naming a scope (`amp.api:threads:write`, `amp.api:threads.meta:read`, `amp.api:threads.contents:read`). — [Execute mode](https://ampcode.com/docs/cli/execute-mode), [Amp external API](https://ampcode.com/api/external)
- Limits/pricing: 429 after "more than 100 threads in the current minute" or 100 messages/minute; each user can burst 20 metered orbs then one new orb per five minutes; an orb pauses 5 min after the agent stops or 20 min after last interaction; Hobby is free with pay-as-you-go orbs, Megawatt is $20/mo incl. 45,000 orb minutes and $20 inference credits; credits are charged at model cost with no markup for non-enterprise. — [Amp external API](https://ampcode.com/api/external), [Orbs](https://ampcode.com/docs/orbs), [Pricing](https://ampcode.com/docs/pricing)
- Handoff/sharing: handoff is a prompt-level action ("Handoff and …" starts a new thread with relevant context), not a documented CLI subcommand; `amp threads share T-… --visibility unlisted`. "Cross-Client Access" lets the web app send messages to a running CLI thread; workspace admins can disable it. — [Threads](https://ampcode.com/docs/threads), [Cross-Client Access](https://ampcode.com/docs/cli/remote-control)

#### T3 Code (unit of work: **thread**; one user-to-agent cycle is a **turn/run**)

- "The open-source control plane for coding agents"; it "runs the coding agents on your machine"; "One server, and every client shows the same threads." Drives Claude Code, Codex, OpenCode, Grok Build, Antigravity, Kiro, Pi, Muse Code, fx and "any ACP agent", using agents you are already signed in to. — [t3code README](https://github.com/pingdotgg/t3code)
- Code executes on the machine running the T3 server ("environment"): "Execution stays in the environment that owns the workspace." — [docs/internals/01_architecture.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/01_architecture.md)
- Documented programmatic surface 1, MCP: `https://<environment-address>/mcp`, OAuth (PKCE, no client id/secret), sign-ins last 30 days. Tools: `t3_thread_launch` (start), `t3_thread_send`, `t3_thread_wait`, `t3_thread_read`, `t3_thread_list`, `t3_thread_configure`, `t3_thread_interrupt`, `t3_thread_force_stop`, `t3_project_list`/`t3_project_create`/`t3_project_clone`, `pull_request_create`, `t3_worktree_status`. Access levels: read-only, or supervised up to full access. — [docs/user/outside-agents.md](https://github.com/pingdotgg/t3code/blob/main/docs/user/outside-agents.md); tool names from [apps/server/src/mcp/toolkits](https://github.com/pingdotgg/t3code/tree/main/apps/server/src/mcp/toolkits)
- Documented programmatic surface 2, host CLI (no OAuth, on the server machine): `id=$(t3 thread start . "…")`, `t3 thread send "$id" "…" --wait`, `t3 thread show "$id"`, `t3 thread configure`, `t3 thread list`; flags `--worktree <base-branch>`, `--provider <id> --model <slug>`, `--option id=value`, `--json`; "`--wait` prints the reply and exits `1` on failure/stop or `2` when waiting for user input." — [docs/user/outside-agents.md](https://github.com/pingdotgg/t3code/blob/main/docs/user/outside-agents.md)
- (c) Observe: `t3_thread_wait` (returns on a terminal run; result has `status`, `timedOut`, `runId`, optional `output`), plus MCP Events (`io.modelcontextprotocol/events`): "Bots can poll, stream, or subscribe via HTTPS webhooks (up to 1-hour leases; latest 1,000 milestones buffered in memory) for turn, approval, guest, PR watch, and workflow events." — [docs/user/outside-agents.md](https://github.com/pingdotgg/t3code/blob/main/docs/user/outside-agents.md), [packages/contracts/src/orchestratorMcp.ts](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/orchestratorMcp.ts)
- (e) Cancel: `t3_thread_interrupt` (`threadId`, optional `runId`, `stop: true` to act like the Stop button). — [packages/contracts/src/orchestratorMcp.ts](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/orchestratorMcp.ts)
- Remote reachability: `t3 serve --lan`, `t3 serve --tailscale-serve`, `t3 up` (background service), T3 Connect relay (free accounts link 3 hosts). OAuth for `/mcp` needs `https://` or `localhost`; cloud assistants need T3 Connect. — [docs/user/remote-access.md](https://github.com/pingdotgg/t3code/blob/main/docs/user/remote-access.md)
- Details of the data model and internal WebSocket RPC are in the "T3 Code project and thread model" section below.

#### Shelley / exe.dev (unit of work: **conversation**, with `conversation_id` and `slug`)

- Shelley is "a mobile-friendly, web-based, multi-conversation, multi-modal, multi-model, single-user coding agent" in Go + SQLite; it has no built-in authorization or sandboxing. — [shelley README](https://github.com/boldsoftware/shelley)
- On an exe.dev VM built from the default `exeuntu` image Shelley "is running on port 9999" and its UI is at `<vm>.shelley.exe.xyz`; the binary's own `-port` flag defaults to `9000`. — [exe.dev Shelley docs](https://exe.dev/docs/shelley), [cmd/shelley/main.go](https://github.com/boldsoftware/shelley/blob/main/cmd/shelley/main.go)
- (a) Start: `POST /api/conversations/new` creates a conversation and posts its first message; body `message`, optional `model`, `cwd`, `conversation_options` (`thinking_level`, `tool_overrides`, …), `project`, `title`. — [API.md](https://github.com/boldsoftware/shelley/blob/main/API.md), [server/handlers.go](https://github.com/boldsoftware/shelley/blob/main/server/handlers.go)
- (b) Follow-up: `POST /api/conversation/<id>/chat` (Go struct `ChatRequest`: `message`, `model`, `cwd`, `conversation_options`, `queue`). — [server/handlers.go](https://github.com/boldsoftware/shelley/blob/main/server/handlers.go)
- (c) Observe: SSE `GET /api/stream2?conversation=&conversation_list_hash=&last_sequence_id=` (frames `data: <json>` with `messages`, `conversation_state`, `heartbeat`, `snapshot_complete`) and legacy `GET /api/conversation/<id>/stream`; messages carry `end_of_turn`, `conversation_state` carries `working`. Polling: `GET /api/conversation/<id>?last_sequence_id=`. — [API.md](https://github.com/boldsoftware/shelley/blob/main/API.md)
- (c) Push: `POST /api/conversation/<id>/hooks` "register an end-of-turn webhook", body `{"url": "…"}`, response `{"status":"registered"}`; also a local `end-of-turn` hook script in `$HOME/.config/shelley/hooks/` whose stdin JSON has `type`, `conversation_id`, `timestamp`, `hostname`, `model`, `conversation_url`, `vm_name`, `final_response`. — [server/handlers.go](https://github.com/boldsoftware/shelley/blob/main/server/handlers.go), [HOOKS.md](https://github.com/boldsoftware/shelley/blob/main/HOOKS.md)
- (d) Result: transcript via `GET /api/conversation/<id>`; code state via `GET /api/git/diffs`, `/api/git/diffs/<commit>`, `/api/git/file-diff/<path>`; no PR object. — [API.md](https://github.com/boldsoftware/shelley/blob/main/API.md)
- (e) Cancel: `POST /api/conversation/<id>/cancel` "interrupts the running loop". — [API.md](https://github.com/boldsoftware/shelley/blob/main/API.md)
- CLI client: `shelley client chat -p "list files"` prints JSON with `conversation_id`; `shelley client read -wait "$ID"`; `shelley client chat -c "$ID" -p "…"`; `shelley client -url http://localhost:9999 -H "X-Exedev-Userid: user" list`; the help text says "This feature is EXPERIMENTAL and may change without notice." — [client/client.go](https://github.com/boldsoftware/shelley/blob/main/client/client.go)
- (f) Auth to reach it from outside: exe.dev's HTTP proxy returns 401 to unauthenticated API clients on private VMs; send `X-Exedev-Authorization: Bearer <token>` (preferred; plain `Authorization: Bearer` is deprecated). Shelley itself can be started with `-require-header`. — [exe.dev docs (all.md)](https://exe.dev/docs/all.md), [cmd/shelley/main.go](https://github.com/boldsoftware/shelley/blob/main/cmd/shelley/main.go)
- exe.dev VM API: "The POST body is the ssh command to run": `POST https://exe.dev/exec` with body e.g. `new`, `Authorization: Bearer <token>`; tokens from `ssh exe.dev ssh-key generate-api-key --label=ci --cmds=new,ls,ssh,rm --exp=30d`; `ssh exe.dev new --json`. — [exe.dev docs (all.md)](https://exe.dev/docs/all.md)
- Repo access on exe.dev: GitHub integration via the exe.dev GitHub App, `integrations add github --name blog --repository ghuser/blog --attach vm:my-vm`, then `git clone https://github.int.exe.xyz/ghuser/blog.git` from the VM (credential stays off the VM). — [exe.dev docs (all.md)](https://exe.dev/docs/all.md)
- Pricing: Work plan "starts at $75/month and includes 2 vCPUs + 4 GiB"; standalone VMs $0.105 per 2 vCPU/4 GiB unit-hour; current plans include no monthly Shelley LLM credit (buy at `exe.dev/user/shelley`), BYOK supported. — [exe.dev docs (all.md)](https://exe.dev/docs/all.md), [exe.dev Shelley docs](https://exe.dev/docs/shelley)

#### OpenAI Codex (unit: **thread**; one cycle is a **turn**)

- `codex exec`: `--json` gives a JSONL stream with `thread.started`, `turn.started`, `turn.completed`, `turn.failed`, `item.*`, `error`; `-o/--output-last-message <path>`; `--output-schema <file>`; `codex exec resume <SESSION_ID>` / `resume --last`; default sandbox read-only, `--sandbox workspace-write`; "--full-auto is no longer supported"; `CODEX_API_KEY` for a single run, otherwise saved CLI login. — [Codex non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode)
- SDK: TypeScript `@openai/codex-sdk` (`new Codex()`, `codex.startThread()`, `thread.run(prompt)` returning `finalResponse`, `codex.resumeThread(threadId)`); Python `openai-codex` (`Codex()`, `thread_start()`, `thread.run()`, `thread_resume()`), which "controls the local Codex app-server over JSON-RPC". "Save `thread.id` and pass it to `codex.thread_resume()`". — [Codex SDK](https://learn.chatgpt.com/docs/codex-sdk)
- App-server: JSON-RPC 2.0 without the `jsonrpc` header; transports stdio JSONL (default), Unix socket, and WebSocket (`--listen ws://IP:PORT`, "experimental and unsupported") with `--ws-auth capability-token` or `signed-bearer-token`. Methods `initialize`, `thread/start`, `thread/resume`, `thread/fork`, `thread/list`, `turn/start`, `turn/steer`, `turn/interrupt`, `review/start`; notifications `thread/started`, `turn/started`, `item/started`, `item/completed`, `item/agentMessage/delta`, `turn/completed`; server requests `item/permissions/requestApproval`, `tool/requestUserInput`. — [Codex app-server](https://learn.chatgpt.com/docs/app-server)
- Codex cloud: tasks are started from ChatGPT web/desktop/mobile against an environment (repository, install script, network access, secrets); results are reviewed in the chat and you "commit or open a pull request". The cloud page documents no REST API or CLI for starting tasks. — [Codex cloud](https://learn.chatgpt.com/docs/cloud)

#### Claude Code (unit: **session**, `session_id`)

- Headless: `claude -p "<prompt>"` with `--output-format text|json|stream-json`; JSON result includes `result`, `session_id`, `total_cost_usd`; `--resume <session_id>` / `--continue`; `--allowedTools`, `--permission-mode`; `--bare` skips hooks/MCP/CLAUDE.md discovery and "doesn't use your subscription login" (needs `ANTHROPIC_API_KEY`); SIGINT ends the turn, SIGTERM exits 143. — [Claude Code headless](https://code.claude.com/docs/en/headless)
- Agent SDK: Python and TypeScript packages that run the Claude Code binary in a process you operate; sessions can be resumed or forked. — [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview)
- Cloud sessions: `claude --cloud "<task>"` creates a cloud session that clones the current directory's GitHub remote at the current branch; follow-up with `claude -p "your message" --cloud <session-id>` which "queues the message into the session and exits without waiting for a reply" and with `--output-format json` returns `{ok, session_id, url}`; `claude --teleport <session-id>` pulls a session into a terminal. Results: Claude pushes a branch; a PR is created from claude.ai/code or by asking. — [Claude Code in the cloud](https://code.claude.com/docs/en/claude-code-on-the-web)
- API trigger for cloud scheduled tasks ("routines"): `POST https://api.anthropic.com/v1/claude_code/routines/{trig_id}/fire` with `Authorization: Bearer sk-ant-oat01-…`, `anthropic-beta: experimental-cc-routine-2026-04-01`, body optional `text`; response `claude_code_session_id`, `claude_code_session_url`. Research preview; "available to claude.ai users only and is not part of the Claude Platform API surface." — [Claude Code scheduled tasks](https://code.claude.com/docs/en/routines)
- Auto-fix: a cloud session can subscribe to a PR's GitHub events (CI failures, review comments); requires the Claude GitHub App. — [Claude Code in the cloud](https://code.claude.com/docs/en/claude-code-on-the-web)

#### Cursor / "Grok Build" Cloud Agents API (unit: **agent** `bc-<uuid>`, each prompt is a **run**)

- Base `https://api.cursor.com`, "Cloud Agents API v1 (public beta)"; auth Basic (API key as username) or Bearer. `POST /v1/agents` (body `prompt.text`, `repos[].url`, `repos[].startingRef`, `autoCreatePR`, `workOnCurrentBranch`, `model.id`, `env`, `envVars`, `mcpServers`, `mode`); `POST /v1/agents/{id}/runs` for follow-up (409 `agent_busy` if active; `"delivery": "steer"` to steer); `GET /v1/agents/{id}/runs/{runId}`; `POST /v1/agents/{id}/runs/{runId}/cancel`; SSE `GET /v1/agents/{id}/runs/{runId}/stream` (events `status`, `assistant`, `thinking`, `tool_call`, `result`, `error`, `done`; resume with `Last-Event-ID`); `POST /v1/agents/{id}/archive`; `DELETE /v1/agents/{id}`. Run statuses `CREATING`, `RUNNING`, `WAITING_FOR_BACKGROUND_WORK`, `FINISHED`, `ERROR`, `CANCELLED`, `EXPIRED`. Run result: `result` text and `git.branches[]` with `repoUrl`, `branch`, `prUrl`. Agent-level webhooks are "coming soon". — [Cloud Agents API endpoints](https://docs.grok.com/build/agents-window/cloud-agent/api/endpoints)

#### Google Jules (unit: **session**; steps are **activities**)

- Base `https://jules.googleapis.com/v1alpha`, header `X-Goog-Api-Key` (max 3 keys); alpha ("we may change specifications, API keys, and definitions"). `GET /sources`; `POST /sessions` (`prompt`, `sourceContext.source`, `sourceContext.githubRepoContext.startingBranch`, `title`, `automationMode: "AUTO_CREATE_PR"`, `requirePlanApproval`); `POST /sessions/{id}:sendMessage`; `POST /sessions/{id}:approvePlan`; `GET /sessions/{id}`; `GET /sessions/{id}/activities`; `DELETE /sessions/{id}`. States `QUEUED`, `PLANNING`, `AWAITING_PLAN_APPROVAL`, `AWAITING_USER_FEEDBACK`, `IN_PROGRESS`, `PAUSED`, `COMPLETED`, `FAILED`. Output `outputs.pullRequest` with `url`, `title`, `description`. Requires the Jules GitHub app on the repo. — [Jules API reference](https://jules.google/docs/api/reference/), [Jules sessions reference](https://jules.google/docs/api/reference/sessions)

#### GitHub Copilot cloud agent (unit: **task**, containing **sessions**)

- REST (public preview): `POST /agents/repos/{owner}/{repo}/tasks` with `prompt` (required), `base_ref`, `head_ref`, `model`, `custom_agent`, `create_pull_request` (default `false`); `GET /agents/repos/{owner}/{repo}/tasks/{task_id}`; `GET /agents/tasks`; `GET /agents/tasks/{task_id}`. States `queued`, `in_progress`, `completed`, `failed`, `idle`, `waiting_for_user`, `timed_out`, `cancelled`. Result in `artifacts[]` with `type` `pull` or `branch`. Auth: GitHub App user access tokens or fine-grained PATs with the "Agent tasks" permission; "GitHub App installation access tokens are not supported for this endpoint." Starting a task requires Copilot Business or Enterprise. — [GitHub REST: agent tasks](https://docs.github.com/en/rest/agent-tasks/agent-tasks)
- Other entry points named: GitHub CLI, GitHub MCP Server, automations on schedule or events. — [GitHub Copilot: create a PR](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/coding-agent/create-a-pr)

#### Devin (unit: **session**)

- v3 is current; `POST https://api.devin.ai/v3/organizations/$DEVIN_ORG_ID/sessions` with `prompt` (optional `create_as_user_id`); auth is a service-user key with `cog_` prefix as `Authorization: Bearer`. An ACP WebSocket endpoint is listed at `wss://api.devin.ai/acp/live` (Personal Access Token). — [Devin API overview](https://docs.devin.ai/api-reference/overview)

#### OpenCode (unit: **session**)

- HTTP API (described as newer/experimental `/api/...`): `POST /api/session`; `POST /api/session/{sessionID}/prompt` ("Returns once the message is queued, not when the agent finishes"); `GET /api/session/{sessionID}/message`; `POST /api/session/{sessionID}/interrupt`; `GET /api/session/{sessionID}/diff` ("Structured per-file diffs of the files a turn changed"); `GET /api/session/active`; `GET /api/event` (event subscription, "Volatile by contract: … events during disconnection are missed", types include `session.status`, `session.idle`, `permission.asked`); `GET /api/experimental/session/{sessionID}/log` (durable log, `follow=true`); `POST /api/session/{sessionID}/permission/{requestID}/reply`. OpenAPI at `/docs/openapi.json`. — [OpenCode server docs](https://opencode.ai/docs/server/)
- CLI: `opencode run "…"`; `opencode --server <URL>` (example `http://localhost:4096`); ACP via `opencode acp`. — [OpenCode CLI docs](https://opencode.ai/docs/cli/), [ACP agents list](https://agentclientprotocol.com/get-started/agents)

#### Factory Droid (unit: **session**)

- `droid exec` flags: `-o, --output-format text|json|stream-json|stream-jsonrpc|acp`; `--input-format stream-jsonrpc` for multi-turn; `-s, --session-id <id>` to continue; `--fork <id>`; `--auto low|medium|high` (without it runs are read-only); `--skip-permissions-unsafe`; `--cwd`, `-w/--worktree`. Auth `FACTORY_API_KEY` (`fk-…`). Runs on the invoking machine. SDKs `@factory/droid-sdk` and Python `droid-sdk`. — [droid exec overview](https://docs.factory.com/cli/droid-exec/overview)

#### OpenHands Cloud (unit: **conversation**)

- Base `https://app.all-hands.dev`, `Authorization: Bearer <API key>`. V1: `POST /api/v1/app-conversations` (`initial_message.content`, `selected_repository`) returns a start task; `GET /api/v1/app-conversations/start-tasks?ids=`; `GET /api/v1/app-conversations?ids=` with `execution_status` values `idle`, `running`, `paused`, `waiting_for_confirmation`, `finished`, `error`, `stuck`; `POST /api/v1/app-conversations/stream-start`. V0 `POST /api/conversations` was "scheduled for removal on April 1, 2026". — [OpenHands Cloud API](https://docs.openhands.dev/openhands/usage/cloud/cloud-api)

### Inferences

- Amp is the only one of the three priority harnesses with a vendor-hosted executor reachable purely over REST with a bearer token; T3 Code and Shelley require a machine you host (T3: any box running `t3 serve`; Shelley: an exe.dev VM or any host running the binary).
- For T3 Code the supported outside-program path is MCP (`/mcp` + OAuth) rather than the WebSocket RPC; the project's own `t3 thread` CLI is implemented by calling those same MCP tools against the local server ([apps/server/src/cli/thread.ts](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/cli/thread.ts)), which suggests the tool set is the intended stable automation contract.
- The Cursor docs redirect to a `docs.grok.com` site calling the product "Grok Build" while keeping `api.cursor.com`; the page does not explain the relationship, so the notes treat it as the Cursor Cloud Agents API under a new docs host.

### Gaps

- Amp: the REST reference was truncated at 100k of 134k characters; I did not see a cancel/stop endpoint, nor how orb repo credentials (GitHub connection) or PR creation are configured ("Shipping Changes" page at `/docs/orbs/shipping` not read; my guess URL 404'd).
- Shelley: the JSON body POSTed to a registered end-of-turn webhook, its retry behaviour, and the exact response of `POST /api/conversations/new` were not read. `ssh exe.dev new --prompt` was not found in the docs I read (unverified whether it exists).
- Codex: `codex cloud` CLI subcommands and any REST API for cloud tasks were not found on the pages read (unverified); `runStreamed()` and SDK cancellation not shown on the SDK page.
- Devin: send-message, get-session, terminate endpoints, status enum and PR fields in v3 were not retrieved (the OpenAPI file was too large for the fetch tool).
- OpenCode: `opencode serve` flags, server password variable and SDK package name were not on the pages read; T3's source depends on `@opencode-ai/sdk` and tests reference a generated server password, which is indirect evidence only.
- Jules: no cancel, streaming, webhook or quota information on the pages read. Copilot: follow-up messages to a task and a logs endpoint were not on the REST page. OpenHands: send-message/stop endpoints for V1 not on the page.
- Factory: the "Droid Execute API" for remote/cloud droids is named in the sidebar but was not read.

## T3 Code project and thread model

### Takeaway

T3 Code is an event-sourced server that owns projects (a directory), threads (durable conversation plus optional branch/worktree), runs (turns), provider sessions and Git-ref checkpoints, and hides each agent behind one adapter interface (`openSession` then `ensureThread`/`startTurn`/`steerTurn`/`interruptTurn`/`rollbackThread`/`forkThread` plus an event stream). An outside program should reuse the MCP tool layer (`t3_thread_launch`, `t3_thread_send`, `t3_thread_wait`, `t3_thread_read`), not the WebSocket RPC, which needs paired scoped sessions and tickets.

### Cited Findings

Vocabulary and data model

- Glossary: **Environment** = "One running server and the machine, credentials, workspace access, and state it owns"; **Project** = "An environment-local workspace record rooted at a directory"; **Worktree** = "A separate Git checkout a thread can use instead of the project's main checkout"; **Thread** = "The durable conversation and work history for a project. Survives provider process exits"; **Turn** = "One user-to-agent cycle (a run)"; **Session** = "The provider runtime attached to a thread. A session can be stopped and resumed without deleting the thread"; **Checkpoint** = "A saved workspace state used for diffs and restore, stored as a hidden Git ref"; **Provider instance** = "One configured provider… Multiple instances can use the same driver". — [docs/internals/00_glossary.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/00_glossary.md)
- `Project` schema: `id`, `title`, `workspaceRoot`, `repositoryIdentity`, `defaultModelSelection`, `defaultThreadEnvMode`, `autoPull`, `scripts`, `trackedFolders`, `pinnedAt`, `archivedAt`, `deletedAt`. `ProjectCreatePayload`: `title`, `workspaceRoot`, `createWorkspaceRootIfMissing`, `defaultModelSelection`, `scripts`, `trackedFolders`. — [packages/contracts/src/project.ts](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/project.ts)
- `OrchestrationV2AppThread` fields include `id`, `projectId`, `title`, `providerInstanceId`, `modelSelection`, `runtimeMode`, `interactionMode`, `branch` (nullable), `worktreePath` (nullable), `linkedPullRequest`, `pullRequests`, `issues`, `activeProviderThreadId`, `forkedFrom`, `lineage`, `archivedAt`, `settledAt`, `deletedAt`. — [packages/contracts/src/orchestrationV2.ts](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/orchestrationV2.ts)
- Run status values: `preparing`, `queued`, `starting`, `running`, `waiting`, `completed`, `interrupted`, `failed`, `cancelled`, `rolled_back`. The MCP-facing thread status is `"idle"` or one of those. — [orchestrationV2.ts](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/orchestrationV2.ts), [orchestratorMcp.ts](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/orchestratorMcp.ts)
- The thread projection holds record sets named `runs`, `attempts`, `nodes`, `subagents`, `providerSessions`, `providerThreads`, `providerTurns`, `runtimeRequests`, `messages`, `plans`, `turnItems`, `checkpointScopes`, `checkpoints`, `contextHandoffs`, `contextTransfers`. So the app thread is distinct from the provider's native thread (`OrchestrationV2ProviderThread`) and native turn (`OrchestrationV2ProviderTurn`). — [orchestrationV2.ts](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/orchestrationV2.ts)
- Identity rule: "App IDs are primary; provider IDs are refs. Never match native provider IDs globally without provider/session/thread scope". — [docs/internals/03_providers.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/03_providers.md)

Adding a project

- CLI `t3 project add <path> --track <folder>` (also `--title`); UI "New project" initialises a Git repo in `~/.t3/projects/<slug>`; "Clone" takes a host pick or a pasted Git/web URL and clones in the background; MCP tools `t3_project_create`, `t3_project_clone`, `t3_project_list`; HTTP routes `/api/projects`, `/api/projects/mutate`; WS RPC `projects.mutate`, `projects.createNew`. — [docs/user/cli.md](https://github.com/pingdotgg/t3code/blob/main/docs/user/cli.md), [docs/user/source-control.md](https://github.com/pingdotgg/t3code/blob/main/docs/user/source-control.md), [packages/contracts/src/rpc.ts](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/rpc.ts)
- "Projects are organizational boundaries, not filesystem sandboxes." — [docs/internals/04_environment-auth.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/04_environment-auth.md)

Threads, branches and worktrees

- A thread launch carries a `workspaceStrategy` that is one of `{type: "root", branch?}`, `{type: "existing_worktree", worktreePath, branch?}`, or `{type: "worktree", baseRef, branch?, startFromOrigin?, repositories?}`. `OrchestrationV2ThreadLaunchInput` = `commandId`, optional `threadId`, `projectId`, `title`, `modelSelection`, `runtimeMode`, `interactionMode`, `workspaceStrategy`, optional `initialMessage {text, attachments}`. — [orchestrationV2.ts](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/orchestrationV2.ts)
- Managed worktrees live under `<baseDir>/worktrees` (`worktreesDir: join(baseDir, "worktrees")`); state DB is `<baseDir>/userdata/statev2.sqlite`. — [apps/server/src/config.ts](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/config.ts)
- Project setup scripts and `t3.json` worktree layout commands run on worktree creation as the server's OS user, only after a person approved the exact command text. — [docs/internals/04_environment-auth.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/04_environment-auth.md)

Provider abstraction

- The boundary is `ProviderAdapterV2` with `instanceId`, `driver`, `getCapabilities()`, `planSelectionTransition()`, and `openSession(input)` returning a `ProviderAdapterV2SessionRuntime`. The runtime's required methods: `ensureThread`, `resumeThread`, `startTurn`, `steerTurn`, `interruptTurn`, `respondToRuntimeRequest`, `readThreadSnapshot`, `rollbackThread`, `forkThread`, plus an `events` stream of `ProviderAdapterV2Event`; optional: `resumeTurn`, `compactThread`, `applyModelSelection`, `stopTask`, `stopSubagent`, `unloadThread`, `injectHistory`. — [packages/provider-core/src/server/ProviderAdapter.ts](https://github.com/pingdotgg/t3code/blob/main/packages/provider-core/src/server/ProviderAdapter.ts)
- Codex is driven through the Codex app-server protocol (`effect-codex-app-server` client, protocol tag `"codex.app-server"`); Claude through `@anthropic-ai/claude-agent-sdk` `query()` (tag `"claude-agent-sdk.query"`); OpenCode through `@opencode-ai/sdk`/`@opencode/client`; generic agents through a shared ACP adapter (`packages/provider-acp`, `effect-acp`). — [CodexAdapterV2.ts](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/orchestration-v2/Adapters/CodexAdapterV2.ts), [ClaudeAdapterV2.ts](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/orchestration-v2/Adapters/ClaudeAdapterV2.ts), [packages/provider-opencode/package.json](https://github.com/pingdotgg/t3code/blob/main/packages/provider-opencode/package.json), [docs/internals/03_providers.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/03_providers.md)
- Capability rule: "Declare only what the provider actually supports. Turn off fork, rollback, steering, or subagent capabilities the provider lacks so orchestration degrades cleanly"; "Never emulate missing permission modes." "Orchestration and clients read declared capabilities, never provider names." Capability groups in the contract: session, thread, turn, streaming, tool, approval, planning, subagent, context, checkpoint, runtime-policy, identity. — [docs/internals/03_providers.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/03_providers.md), [orchestrationV2.ts](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/orchestrationV2.ts)
- Recurring adapter traps listed by the maintainers: "Early Stop. Cancelling before the provider registers the prompt can be ignored or strand a session"; "Work outliving a turn"; "Terminal settlement. Every terminal path (completion, Stop, provider error, process exit) must settle open tool calls, subagents, and pending requests"; classify quota errors as `usage_limit`. — [docs/internals/03_providers.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/03_providers.md)
- T3 injects "the thread's authenticated MCP server so agents can reach T3 tools". — [docs/internals/03_providers.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/03_providers.md)

Event sourcing / orchestration

- "The orchestrator serializes commands and decides events without doing I/O." EventSink commits events, persisted projections, command receipts and outbox effects in one database transaction; the effect worker runs side effects after commit and feeds results back as commands. "A command acknowledgement means intent was committed, not that the work finished." The event log keeps only a bounded replay window. — [docs/internals/01_architecture.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/01_architecture.md)
- Command types (subset): `thread.create`, `thread.archive`, `thread.delete`, `thread.stop`, `thread.fork`, `thread.runtime-mode.set`, `thread.model-selection.set`, `message.dispatch`, `run.interrupt`, `runtime-request.respond`, `checkpoint.rollback`, `provider.switch`, `thread.pull-request.link`, `thread.pull-request.watch`. `message.dispatch` carries `commandId`, `threadId`, `messageId`, `text`, `attachments`, optional `outputSchema`, and a `dispatchMode` of `start_immediately`, `queue_after_active`, `steer_active {targetRunId}`, `restart_active {targetRunId}` or `defer_start`. — [orchestrationV2.ts](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/orchestrationV2.ts)
- Domain event types: `thread.created`, `run.created`, `run.updated`, `run-attempt.created`, `node.updated`, `subagent.updated`, `provider-thread.updated`, `provider-turn.updated`, `runtime-request.updated`, `message.updated`, `turn-item.updated`, `plan.updated`, `checkpoint-scope.created`, `checkpoint.captured`, `checkpoint.rollback-requested`, `context-handoff.updated`. — [orchestrationV2.ts](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/orchestrationV2.ts)
- Server modules: `Orchestrator.ts`, `EventStore.ts`, `EventSink.ts`, `EffectOutbox.ts`, `EffectWorker.ts`, `CommandReceiptStore.ts`, `ProjectionStore.ts`, `ProviderSessionManager.ts`, `ProviderTurnStartService.ts`, `ProviderEventIngestor.ts`, `RunFinalizationService.ts`. — [apps/server/src/orchestration-v2](https://github.com/pingdotgg/t3code/tree/main/apps/server/src/orchestration-v2)

Diffs, checkpoints, revert, PRs

- "A run becomes `completed` when its provider turn ends. The turn-end checkpoint is captured afterward as an outbox effect." "Checkpoints use hidden Git refs, so snapshots never add commits to the user's branch." "If the provider can't roll back its conversation, a checkpoint revert is rejected before the filesystem is touched." — [docs/internals/01_architecture.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/01_architecture.md)
- Ref naming: `CHECKPOINT_REFS_PREFIX = "refs/t3/orchestration-v2/checkpoints"`, one ref per scope and ordinal (`…/<base64url scope key>/ordinal/<n>`). Checkpoint record: `id`, `threadId`, `scopeId`, `runId`, `ordinalWithinScope`, `ref`, `status` (`ready`, `missing`, `error`, `stale`), `files`. Scopes have kinds `root_run`, `subagent`, `tool`, `provider_thread`, `manual`. — [apps/server/src/vcs/VcsDriver.ts](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/vcs/VcsDriver.ts), [apps/server/src/orchestration-v2/CheckpointService.ts](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/orchestration-v2/CheckpointService.ts), [orchestrationV2.ts](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/orchestrationV2.ts)
- Diff reads over RPC: `getTurnDiff`, `getFullThreadDiff`; UI diff sources are "Turn changes", "Uncommitted", "Changes" (branch vs base) and "Commits". — [orchestrationV2.ts](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/orchestrationV2.ts), [docs/user/diffs.md](https://github.com/pingdotgg/t3code/blob/main/docs/user/diffs.md)
- PRs: "Commit, push, and open PRs from a thread's Git actions"; agents use MCP tools `pull_request_create`, `pull_request_read`, `pull_request_update`, `pull_request_merge`, `link_pull_request`, `watch_pull_request`; a thread can link multiple PRs; watch polls every 2 minutes and wakes the agent. GitHub auth is a saved token, `GH_TOKEN`, or `gh auth login`; "Git `push` and `clone` still require Git SSH/HTTPS credentials on the server, separate from API tokens." — [docs/user/source-control.md](https://github.com/pingdotgg/t3code/blob/main/docs/user/source-control.md)
- `pull_request_create` "pushes as the server's OS user"; below Full access, repository push hooks run only after a person approves them by digest. — [docs/internals/04_environment-auth.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/04_environment-auth.md)

Remote server, pairing and auth

- "Each connection joins a client to one environment over HTTP and WebSocket. Direct access, Tailscale, SSH, and T3 Connect change how the client reaches the server; they do not introduce a different execution model." — [docs/internals/05_remote.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/05_remote.md)
- Pairing: `t3 pair` prints a one-time pairing URL/QR ("Treat pairing URLs and codes as passwords"); scoped with `--scope <scope>` (e.g. `orchestration:read`, `terminal:operate`, `filesystem:write`); `t3 auth pairing create`, `t3 auth session issue`, `t3 auth session revoke <id>`; devices unused for 30 days must pair again. — [docs/user/remote-access.md](https://github.com/pingdotgg/t3code/blob/main/docs/user/remote-access.md)
- Session model: cookies, bearer tokens and DPoP tokens share one scoped session model; "Bearer and DPoP clients mint short-lived tickets over authenticated HTTP so long-lived tokens never appear in socket URLs"; "every RPC declares and checks its required scope". HTTP routes include `/api/auth/pairing-token`, `/api/auth/session`, `/api/auth/websocket-ticket`, `/ws`, `/.well-known/t3/environment`. — [docs/internals/04_environment-auth.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/04_environment-auth.md), [apps/server/src](https://github.com/pingdotgg/t3code/tree/main/apps/server/src)
- MCP clients are a separate audience: PKCE OAuth on `/mcp` with stateless client registration (`/oauth/mcp/register`, `/oauth/mcp/authorize`, `/oauth/mcp/token`); "Every non-`/mcp` HTTP and WebSocket route rejects `mcp-client` sessions"; users grant "read-only access or a runtime-mode ceiling rather than raw scopes". — [docs/internals/04_environment-auth.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/04_environment-auth.md)
- Peer links: one environment's agents work in another "by signing in to the target's `/mcp` as an ordinary OAuth client (`t3code-peer-link`)"; threads launched that way carry an immutable `linkOrigin`. — [docs/internals/05_remote.md](https://github.com/pingdotgg/t3code/blob/main/docs/internals/05_remote.md)

What an outside program can reuse

- WS RPC surface for first-party clients: `launchThread`, `dispatchCommand` (returns `{sequence}`), `subscribeThread`, `subscribeShell`, `getThreadProjection`, `getTurnDiff`, `getFullThreadDiff`, `forceStopThread`. — [orchestrationV2.ts `OrchestrationV2RpcSchemas`](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/orchestrationV2.ts)
- The host CLI builds on MCP: `apps/server/src/cli/thread.ts` opens an MCP tool session against `new URL("/mcp", origin)` and calls `t3_project_list`, `t3_thread_launch`, `t3_thread_send`, `t3_thread_wait`, `t3_thread_read`, `t3_thread_configure`, `t3_pending_request`. — [apps/server/src/cli/thread.ts](https://github.com/pingdotgg/t3code/blob/main/apps/server/src/cli/thread.ts)
- `t3_thread_wait` result: `threadId`, `runId`, `status`, `timedOut`, optional `resultRun`, optional `output` ("What the run returned against the `outputSchema` it was sent with"). — [orchestratorMcp.ts](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/orchestratorMcp.ts)

### Inferences

- The minimum an outside program needs for T3 is: an MCP client with OAuth, then `t3_project_list` (or `t3_project_create`/`t3_project_clone`) to get a `projectId`, `t3_thread_launch` (with a worktree base branch) to get a `threadId`, `t3_thread_wait`/events for completion, `t3_thread_read` for the transcript, `pull_request_create` or `t3_worktree_status` for the code result, and `t3_thread_interrupt` to cancel. No WebSocket work is needed.
- Design ideas worth borrowing, independent of using T3 itself: (1) app thread id is primary and the provider's native session/thread id is a stored reference; (2) the thread, not the provider session, owns branch/worktree and PR links; (3) "accepted" (command committed) is separate from "finished" (run status), with idempotent command ids; (4) checkpoints as hidden Git refs per turn give per-turn diffs and revert without touching the user's branch; (5) capabilities are declared per provider and the orchestrator degrades instead of emulating.
- T3's adapter interface is much larger than a remote-control interface needs (about nine required methods plus an event stream) because it owns approvals, rollback and fork; a delegating assistant that only starts work and reads results needs a strict subset (`start`, `send/steer`, `interrupt`, events, snapshot).

### Gaps

- I did not read the full `t3_thread_launch` input schema (field names for prompt, worktree, provider/model), the WebSocket wire format, or `docs/internals/09_connection-runtime.md` and `06_t3-connect.md`.
- How the checkpoint tree is captured (which Git plumbing) and how revert restores files were not read in `apps/server/src/checkpointing/CheckpointStore.ts` / `GitVcsDriverCore.ts`.
- Licence terms and T3 Connect's terms for third-party automation were not checked.

## Protocols: ACP, A2A and MCP tasks; which harnesses speak which

### Takeaway

ACP is the de facto local agent-driving protocol (JSON-RPC over stdio, `session/new` → `session/prompt` → `session/update` stream → stop reason) and most CLI agents now speak it, but it deliberately leaves out remote transport, repo provisioning and result artefacts. A2A 1.0 and the MCP Tasks extension both model a remote long-running task with states and polling/push, but none of the coding harnesses surveyed documents an A2A endpoint.

### Cited Findings

- ACP baseline agent methods: `initialize`, `authenticate`, `session/new`, `session/prompt`; optional `session/load` (capability `loadSession`), `session/list`, `session/resume`, `session/close`, `session/delete`, `session/set_mode`, `session/set_config_option`, `session/set_title`; notification `session/cancel`. Client methods: `session/request_permission` (baseline), `fs/read_text_file`, `fs/write_text_file`, `terminal/create|output|release|wait_for_exit|kill`, `elicitation/create`; client notification `session/update`. — [ACP overview](https://agentclientprotocol.com/protocol/overview)
- `session/new` params: `cwd` ("MUST be an absolute path"), `mcpServers`, optional `additionalDirectories`, optional `systemPrompt`; response `sessionId`. `session/load` must "replay the entire conversation to the Client in the form of `session/update` notifications"; `session/resume` "MUST NOT replay the conversation history". — [ACP session setup](https://agentclientprotocol.com/protocol/session-setup)
- `session/prompt` params `sessionId`, `prompt` (ContentBlock[]); the response arrives when the turn ends with `stopReason` one of `end_turn`, `max_tokens`, `max_turn_requests`, `refusal`, `cancelled`. `session/update` variants include `agent_message_chunk`, `agent_thought_chunk`, `tool_call`, `tool_call_update`, `plan`, `usage_update`, `session_info_update`. On `session/cancel` the client "MUST respond to all pending `session/request_permission` requests with the `cancelled` outcome" and the agent "MUST … return the `cancelled` stop reason". — [ACP prompt turn](https://agentclientprotocol.com/protocol/prompt-turn)
- Transport: "The protocol currently defines one transport mechanism for agent-client communication: stdio." A remote transport "based on Streamable HTTP is being specified in the transport RFD"; custom transports are allowed. — [ACP transports](https://agentclientprotocol.com/protocol/transports)
- ACP agents listed (about 65) include Codex CLI (via `codex-acp` adapter), Claude Agent SDK (via `claude-agent-acp` adapter), OpenCode (`opencode acp`), Cursor, GitHub Copilot CLI (`copilot --acp --stdio`, public preview), Gemini CLI (`gemini --acp`), Factory Droid, OpenHands (`openhands acp`), Goose, Pi (`pi-acp` adapter), Grok Build, Kiro CLI. Amp, Jules, Devin and Shelley are not on the list. — [ACP agents](https://agentclientprotocol.com/get-started/agents)
- Devin separately lists an "ACP WebSocket: `wss://api.devin.ai/acp/live`". Factory lists `acp` as a `droid exec` output format. T3 Code is an ACP client ("any ACP agent"). — [Devin API overview](https://docs.devin.ai/api-reference/overview), [droid exec overview](https://docs.factory.com/cli/droid-exec/overview), [t3code README](https://github.com/pingdotgg/t3code)
- A2A: latest released version `1.0.0`. Operations: Send Message, Send Streaming Message, Get Task, List Tasks, Cancel Task, Subscribe to Task, Create/Get/List/Delete Push Notification Config, Get Extended Agent Card. Task fields `id`, `contextId`, `status`, `artifacts`, `history`, `metadata`. States `TASK_STATE_SUBMITTED`, `TASK_STATE_WORKING`, `TASK_STATE_COMPLETED`, `TASK_STATE_FAILED`, `TASK_STATE_CANCELED`, `TASK_STATE_INPUT_REQUIRED`, `TASK_STATE_REJECTED`, `TASK_STATE_AUTH_REQUIRED`. Bindings JSON-RPC, gRPC, HTTP+JSON. Push: "the agent will send HTTP POST requests to the configured webhook URL". — [A2A specification](https://a2a-protocol.org/latest/specification/)
- MCP Tasks is now an extension (`io.modelcontextprotocol/tasks`, spec in the `ext-tasks` repo): the server returns a `CreateTaskResult` (`resultType: "task"`) with `taskId`, status, `ttlMs`, `pollIntervalMs`; client polls `tasks/get`, answers `input_required` via `tasks/update`, cancels with `tasks/cancel` ("Cancellation is cooperative"); statuses `working`, `input_required`, `completed`, `failed`, `cancelled`; optional push via `notifications/tasks`. "Persist task IDs … so polling can resume after a client crash or restart." — [MCP Tasks](https://modelcontextprotocol.io/specification/draft/basic/utilities/tasks)
- T3 Code uses a separate MCP extension for push: `io.modelcontextprotocol/events` with poll, stream or HTTPS webhooks. — [T3 outside-agents doc](https://github.com/pingdotgg/t3code/blob/main/docs/user/outside-agents.md)

### Inferences

- What ACP does not cover, read off the method list and transport page: a stable remote transport and its auth; cloning or selecting a repo/branch (only a `cwd` path on the agent's filesystem); worktree/branch management; a result object (no summary/diff/PR in the `session/prompt` response, only a stop reason); completion push when the client is disconnected; and queuing/steering a second prompt during a turn (not described on the prompt-turn page).
- ACP's client-side `fs/*` and `terminal/*` methods assume the client and agent share a machine, which fits "drive a local CLI agent" and not "delegate to a vendor cloud".
- A2A's Task and MCP Tasks' status sets map almost one-to-one onto the vendor state enums (working / input-required / completed / failed / cancelled), so either is a reasonable vocabulary for a common interface even though the vendors do not expose them.

### Gaps

- No source found stating that any surveyed coding harness exposes an A2A server; treated as "not documented", not "confirmed absent".
- The ACP Streamable HTTP RFD's status and the semantics of `session/list` were not read. The A2A spec page was truncated before the Agent Card location and push delivery details.
- Whether Amp speaks ACP through a third-party adapter is unverified (it is absent from the official list).

## What is the lowest common denominator across them?

### Takeaway

Five verbs fit every surveyed harness: `start(workspace, prompt) -> id`, `send(id, message)`, `status(id)`, `result(id)`, `cancel(id)`; `status` must be pollable because not all can push. The only parts that do not unify are how the workspace is named (repo URL + ref, a pre-registered project/source/environment, or a local path) and what `result` contains.

### Cited Findings

- Start returns an id immediately while work continues: Amp `POST /threads` ("returns once the thread is accepted"), OpenCode prompt ("Returns once the message is queued"), Cursor `POST /v1/agents`, Jules `POST /sessions`, Copilot `POST /agents/repos/{owner}/{repo}/tasks`, OpenHands start task, T3 ("A command acknowledgement means intent was committed, not that the work finished"). — [Amp external API](https://ampcode.com/api/external), [OpenCode server docs](https://opencode.ai/docs/server/), [Cloud Agents API endpoints](https://docs.grok.com/build/agents-window/cloud-agent/api/endpoints), [Jules API reference](https://jules.google/docs/api/reference/), [GitHub REST: agent tasks](https://docs.github.com/en/rest/agent-tasks/agent-tasks), [OpenHands Cloud API](https://docs.openhands.dev/openhands/usage/cloud/cloud-api), [T3 architecture](https://github.com/pingdotgg/t3code/blob/main/docs/internals/01_architecture.md)
- Workspace naming differs: Amp takes `project` (repo derived from the project); Cursor takes `repos[].url` + `startingRef`; Jules takes `sourceContext.source` + `startingBranch`; Copilot puts owner/repo in the path with `base_ref`; OpenHands takes `selected_repository`; T3 takes `projectId` + `workspaceStrategy`; Shelley, Codex exec, Claude `-p`, droid exec and ACP take a local `cwd`. — sources as above plus [Shelley API.md](https://github.com/boldsoftware/shelley/blob/main/API.md), [ACP session setup](https://agentclientprotocol.com/protocol/session-setup)
- Follow-up while busy differs: Amp queues unless `steer: true`; Cursor returns `409 agent_busy` unless `"delivery": "steer"`; Codex app-server has `turn/steer`; T3 has `dispatchMode` `queue_after_active` / `steer_active`; Shelley has `queue`; Claude cloud "queues the message into the session". — [Amp external API](https://ampcode.com/api/external), [Cloud Agents API endpoints](https://docs.grok.com/build/agents-window/cloud-agent/api/endpoints), [Codex app-server](https://learn.chatgpt.com/docs/app-server), [T3 orchestrationV2.ts](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/orchestrationV2.ts), [Shelley handlers.go](https://github.com/boldsoftware/shelley/blob/main/server/handlers.go), [Claude Code in the cloud](https://code.claude.com/docs/en/claude-code-on-the-web)
- Status vocabularies: Amp `working|idle|awaiting_approval|error`; Cursor run `CREATING|RUNNING|WAITING_FOR_BACKGROUND_WORK|FINISHED|ERROR|CANCELLED|EXPIRED`; Jules `QUEUED|PLANNING|AWAITING_PLAN_APPROVAL|AWAITING_USER_FEEDBACK|IN_PROGRESS|PAUSED|COMPLETED|FAILED`; Copilot `queued|in_progress|completed|failed|idle|waiting_for_user|timed_out|cancelled`; OpenHands `idle|running|paused|waiting_for_confirmation|finished|error|stuck`; T3 `idle` + run statuses; ACP stop reasons. — sources as in the per-harness section

### Inferences

- A common status enum that loses nothing important: `queued`, `running`, `needs_input` (approval, plan approval, question), `idle/done`, `failed`, `cancelled`. Every vendor enum maps onto it; `needs_input` is present in Amp, Jules, Copilot, OpenHands, T3, A2A and MCP Tasks.
- Two unit levels recur: a long-lived container (thread/session/agent/task/conversation) and a per-prompt cycle (turn/run/session-within-task). A minimal interface can expose only the container id and treat "the latest run" implicitly, as Amp, Jules and Shelley do; Cursor and T3 expose run ids for cancel and result.
- "Workspace" is best modelled as an opaque per-harness reference resolved before `start` (project id, source name, repo URL + ref, or path), because no single shape (`repo, ref`) is accepted by all: Amp and T3 require a pre-registered project, Jules a pre-connected source.
- Cancel is the weakest verb: confirmed for Cursor, Codex app-server, OpenCode, Shelley, T3, ACP and Agent SDK; not found for Amp REST or Jules; so the interface should allow "cancel unsupported".

### Gaps

- Not verified by execution: none of these calls were run, so idempotency behaviour and error shapes are from docs only.

## Which are push-capable (webhooks/streams) vs poll-only?

### Takeaway

Outbound completion webhooks are rare: only T3 Code (MCP Events webhooks) and Shelley (per-conversation end-of-turn webhook) document one for the unit of work; streams exist for local CLIs/SDKs, Cursor, OpenCode and Shelley; Amp REST, Jules, Copilot, Devin and OpenHands are poll-first in what I read.

### Cited Findings

- T3 Code: MCP Events "poll, stream, or subscribe via HTTPS webhooks (up to 1-hour leases; latest 1,000 milestones buffered in memory)". — [T3 outside-agents doc](https://github.com/pingdotgg/t3code/blob/main/docs/user/outside-agents.md)
- Shelley: `POST /api/conversation/<id>/hooks` registers "a webhook URL to post whenever a top-level turn ends"; SSE via `/api/stream2`. — [Shelley convo.go](https://github.com/boldsoftware/shelley/blob/main/server/convo.go), [API.md](https://github.com/boldsoftware/shelley/blob/main/API.md)
- Amp: REST guidance is to poll `metadata`; the SSE endpoint covers thread-list changes and is closed about every 60 seconds; `--stream-json` streams only while the CLI process is attached. — [Amp external API](https://ampcode.com/api/external), [Streaming JSON](https://ampcode.com/docs/cli/streaming-json)
- Cursor: per-run and per-agent SSE with `Last-Event-ID` resume and `410 stream_expired`; agent-level webhooks "coming soon"; "Opening streams allows 60 requests a minute and 600 an hour". — [Cloud Agents API endpoints](https://docs.grok.com/build/agents-window/cloud-agent/api/endpoints)
- OpenCode: `GET /api/event` is volatile ("events during disconnection are missed"); an experimental durable per-session log with `follow=true` exists. — [OpenCode server docs](https://opencode.ai/docs/server/)
- Jules: "the agent's progress can be checked by polling with `GetSession` or `ListSessions`". — [Jules API reference](https://jules.google/docs/api/reference/)
- Stream-while-attached (local process): Codex `--json` JSONL and app-server notifications; Claude `--output-format stream-json`; droid `stream-json`/`stream-jsonrpc`; ACP `session/update`. — [Codex non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode), [Claude Code headless](https://code.claude.com/docs/en/headless), [droid exec overview](https://docs.factory.com/cli/droid-exec/overview), [ACP prompt turn](https://agentclientprotocol.com/protocol/prompt-turn)
- Protocol-level push: A2A push notification configs; MCP Tasks `notifications/tasks` with "Polling is the default". — [A2A specification](https://a2a-protocol.org/latest/specification/), [MCP Tasks](https://modelcontextprotocol.io/specification/draft/basic/utilities/tasks)

### Inferences

- A common interface has to treat polling as the baseline and push as an optional accelerator, the same stance MCP Tasks takes.
- GitHub itself is a universal push channel for harnesses that open PRs (Jules, Copilot, Cursor, Claude cloud): a PR-opened or check-run webhook on the repo signals completion without any vendor webhook. This is an inference; none of the vendor docs recommends it.
- Amp's ~10 s state lag and 60 s SSE recycle mean a poll interval of several seconds is the practical floor there.

### Gaps

- Devin, Copilot and OpenHands webhook support were not found in the pages read (unverified either way).

## Which resume a session after disconnect, and how is the session id persisted?

### Takeaway

All of them resume by a caller-held id; the difference is where the state lives. Vendor-cloud and server harnesses keep state server-side so the id alone is enough from any machine; local CLIs keep transcripts on the machine that ran them, so the id is only valid there.

### Cited Findings

- Amp: thread ids `T-…` with URL `https://ampcode.com/threads/T-…`; the same thread opens in web, CLI and apps; continue with `continue: 'T-…'` or `amp threads continue T-…`. — [Threads](https://ampcode.com/docs/threads), [Amp SDK docs](https://ampcode.com/docs/sdk)
- T3 Code: the thread "Survives provider process exits"; a provider session "can be stopped and resumed without deleting the thread"; state in `statev2.sqlite`; the adapter runtime exposes `resumeThread` and optional `canResumeAfterRestart`. — [T3 glossary](https://github.com/pingdotgg/t3code/blob/main/docs/internals/00_glossary.md), [ProviderAdapter.ts](https://github.com/pingdotgg/t3code/blob/main/packages/provider-core/src/server/ProviderAdapter.ts)
- Shelley: conversations are rows in SQLite on the VM; clients resync with `last_sequence_id`. — [shelley README](https://github.com/boldsoftware/shelley), [API.md](https://github.com/boldsoftware/shelley/blob/main/API.md)
- Codex: `codex exec resume <SESSION_ID>` reuses "the session's working directory, workspace roots, and sandbox permissions"; `--ephemeral` avoids saving rollout files; SDK says "Save `thread.id`". — [Codex non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode), [Codex SDK](https://learn.chatgpt.com/docs/codex-sdk)
- Claude Code: capture `session_id` from `--output-format json` and pass `--resume "$session_id"`; "Claude Code finds the session by its ID in any project on this machine"; `--resume` also accepts a transcript `.jsonl` path; `--resume` "doesn't list cloud sessions" (use `--teleport`). — [Claude Code headless](https://code.claude.com/docs/en/headless), [Claude Code in the cloud](https://code.claude.com/docs/en/claude-code-on-the-web)
- Cursor: agent id `bc-<uuid>`; streams resume with `Last-Event-ID`. Droid: `-s, --session-id`. ACP: `session/load` (replay) or `session/resume` (no replay), both capability-gated. — [Cloud Agents API endpoints](https://docs.grok.com/build/agents-window/cloud-agent/api/endpoints), [droid exec overview](https://docs.factory.com/cli/droid-exec/overview), [ACP session setup](https://agentclientprotocol.com/protocol/session-setup)
- Sessions can expire: Claude "Cloud sessions stop after a period of inactivity and the session's VM is reclaimed"; Amp orbs pause after idle and "resume with state intact"; Cursor runs can be `EXPIRED`. — [Claude Code in the cloud](https://code.claude.com/docs/en/claude-code-on-the-web), [Orbs](https://ampcode.com/docs/orbs), [Cloud Agents API endpoints](https://docs.grok.com/build/agents-window/cloud-agent/api/endpoints)

### Inferences

- The delegating assistant should store its own record `{harness, external id, workspace ref, host/machine}` and treat the external id as a reference, the same split T3 uses between app thread and provider thread.
- For local-CLI harnesses, the machine identity is part of the session identity; a remote server you host (T3, Shelley, `opencode serve`, Codex app-server) turns that into a network-addressable id.

### Gaps

- Retention periods for Amp threads, Jules sessions and Cursor agents were not found (Amp usage data is limited to 90/180 days, which is about usage, not threads).

## How does each receive repo access and credentials?

### Takeaway

Three patterns: a vendor GitHub App installed on the repo (cloud harnesses), the ambient Git/`gh` credentials of the machine that runs the agent (local and self-hosted harnesses), or a platform-brokered proxy that keeps tokens off the sandbox (exe.dev, Claude cloud).

### Cited Findings

- Claude cloud: "GitHub App" or `/web-setup` (sends your local `gh` token to your Claude account); "your GitHub credentials stay encrypted on Anthropic's servers and never enter a session's VM", going through a GitHub proxy; without the app, the CLI can bundle and upload a local repo (under 100 MB). — [Claude Code in the cloud](https://code.claude.com/docs/en/claude-code-on-the-web)
- Jules: "The Jules GitHub app must be installed first"; sources listed via `GET /sources`. — [Jules API reference](https://jules.google/docs/api/reference/)
- Copilot: user-scoped token with "Agent tasks" permission; installation tokens not accepted. — [GitHub REST: agent tasks](https://docs.github.com/en/rest/agent-tasks/agent-tasks)
- exe.dev: GitHub App integration attached to a VM, clone via `https://github.int.exe.xyz/<owner>/<repo>.git`, `--readonly` and `--act-as-user` options. — [exe.dev docs (all.md)](https://exe.dev/docs/all.md)
- T3 Code: server's own Git SSH/HTTPS credentials for push/clone; API token from Settings, `GH_TOKEN`, or `gh auth login`. — [T3 source-control doc](https://github.com/pingdotgg/t3code/blob/main/docs/user/source-control.md)
- Amp: repo comes from the Amp project; `amp clone` for an Amp-hosted project; a "read-only Git credential" can fetch pushed work; runner threads use the runner OS user's files and credentials. — [Orbs](https://ampcode.com/docs/orbs), [Runners](https://ampcode.com/docs/cli/runners)
- Codex cloud: an environment holds the repository, install script, network access, HTTP secrets and env vars. — [Codex cloud](https://learn.chatgpt.com/docs/cloud)
- Cursor: `repos[].url` on create plus `envVars` (max 50) and `env` type `cloud|pool|machine`. — [Cloud Agents API endpoints](https://docs.grok.com/build/agents-window/cloud-agent/api/endpoints)
- Local CLIs (Codex exec, Claude `-p`, droid exec, ACP agents) work in a checkout already on disk; Codex requires a Git repo unless `--skip-git-repo-check`. — [Codex non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode)

### Inferences

- Repo provisioning is a one-time, per-harness, human-in-the-loop setup step (install an app, connect a project) in every cloud harness; it cannot be folded into `start()`. A common interface should model it as a prior "workspace is connected for harness X" fact.
- For self-hosted harnesses the delegating assistant (or its sandbox provider) must itself supply the checkout and push credentials.

### Gaps

- How Amp orbs obtain GitHub push credentials, and how Cursor authorises `repos[].url` (GitHub App vs token), were not read.

## Which return a PR vs a local diff vs just a transcript?

### Takeaway

Cloud harnesses with a GitHub App return a branch and optionally a PR URL as structured fields; server/self-hosted harnesses return a transcript plus a diff endpoint and leave PR creation to a tool call or the caller; local CLIs return only a final message and leave changes in the working tree.

### Cited Findings

- Structured PR/branch: Cursor run `git.branches[]` with `branch`, `prUrl` (create with `autoCreatePR`); Jules `outputs.pullRequest.url` (with `automationMode: "AUTO_CREATE_PR"`; "By default, no PR is created"); Copilot `artifacts[]` of type `pull` or `branch` (`create_pull_request` default `false`). — [Cloud Agents API endpoints](https://docs.grok.com/build/agents-window/cloud-agent/api/endpoints), [Jules API reference](https://jules.google/docs/api/reference/), [GitHub REST: agent tasks](https://docs.github.com/en/rest/agent-tasks/agent-tasks)
- Branch pushed, PR by request: Claude cloud ("After Claude pushes its changes to a branch…"; "you can create a PR from claude.ai/code"); Codex cloud ("commit or open a pull request" from the chat). — [Claude Code in the cloud](https://code.claude.com/docs/en/claude-code-on-the-web), [Codex cloud](https://learn.chatgpt.com/docs/cloud)
- Diff endpoints: OpenCode `GET /api/session/{sessionID}/diff`; Shelley `/api/git/diffs`; T3 `getTurnDiff`/`getFullThreadDiff` plus agent tool `pull_request_create` and thread field `pullRequests`; Amp `amp sync --apply <thread>` and the thread's changes view. — [OpenCode server docs](https://opencode.ai/docs/server/), [Shelley API.md](https://github.com/boldsoftware/shelley/blob/main/API.md), [T3 orchestrationV2.ts](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/orchestrationV2.ts), [Orbs](https://ampcode.com/docs/orbs)
- Final text only: Amp `result.result`; Codex `finalResponse` / `--output-last-message`; Claude `result` (or `structured_output` with `--json-schema`); ACP `stopReason` only. Structured output on request: Codex `--output-schema`, Claude `--json-schema`, T3 `outputSchema` on `message.dispatch`. — [Streaming JSON](https://ampcode.com/docs/cli/streaming-json), [Codex SDK](https://learn.chatgpt.com/docs/codex-sdk), [Claude Code headless](https://code.claude.com/docs/en/headless), [ACP prompt turn](https://agentclientprotocol.com/protocol/prompt-turn), [T3 orchestrationV2.ts](https://github.com/pingdotgg/t3code/blob/main/packages/contracts/src/orchestrationV2.ts)

### Inferences

- `result(id)` in a common interface should be `{summary text, optional branch, optional PR URL, optional diff handle}` with every field except the summary optional; the summary (last assistant message) is the only thing all of them return.
- Where no PR field exists (Amp, Shelley, local CLIs), the reliable way to get a branch/PR reference is to ask for it in the prompt and/or request structured output, or have the caller push from a worktree it controls.

### Gaps

- Whether Amp thread metadata exposes pushed branch or PR links was not seen in the truncated REST reference; Devin's PR fields in v3 were not retrieved.

## Documented gotchas: rate limits, subscription vs API key auth, terms on third-party automation

### Takeaway

The main hazards are auth-mode restrictions (subscription logins are often not allowed or not available for automation), preview/alpha status on almost every cloud API, and trust issues when running headless in untrusted repos.

### Cited Findings

- Anthropic: "Unless previously approved, Anthropic does not allow third party developers to offer claude.ai login or rate limits for their products, including agents built on the Claude Agent SDK. Use the API key authentication methods". — [Agent SDK overview](https://code.claude.com/docs/en/agent-sdk/overview)
- Claude cloud features need a claude.ai account: "`--cloud` requires an Anthropic account. It's not available when Claude Code is configured for Amazon Bedrock… or another third-party provider"; teleport "requires claude.ai subscription authentication"; cloud sessions count against plan usage limits. — [Claude Code in the cloud](https://code.claude.com/docs/en/claude-code-on-the-web)
- Claude headless trust: without `--bare`, "`claude -p` runs the hooks in a project's `.claude/settings.json` and connects the MCP servers in its `.mcp.json`, even in a folder you've never trusted". — [Claude Code headless](https://code.claude.com/docs/en/headless)
- Codex: ChatGPT-managed auth in CI is "an advanced option"; `~/.codex/auth.json` "contains access tokens"; do not use it for public repos; WebSocket app-server transport is "experimental and unsupported". — [Codex non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode), [Codex app-server](https://learn.chatgpt.com/docs/app-server)
- Amp: CLI "rejects the short-lived session token that `amp login` stores" for scripts; REST messages only to "the token owner's own orb threads and Spaces"; M2M clients cannot create threads; 100 threads/min and 100 messages/min; orb spawn pacing; admins can disable Cross-Client Access. — [Execute mode](https://ampcode.com/docs/cli/execute-mode), [Amp external API](https://ampcode.com/api/external), [Orbs](https://ampcode.com/docs/orbs), [Cross-Client Access](https://ampcode.com/docs/cli/remote-control)
- Preview status: Jules API alpha, max 3 keys; Copilot agent-task endpoints "in public preview and … subject to change" and need Copilot Business/Enterprise; Cursor Cloud Agents API "public beta"; Claude `/fire` endpoint under a dated beta header; OpenHands V0 removed; Shelley client "EXPERIMENTAL and may change without notice". — sources as in the per-harness section
- T3 Code: custom frontends "at your own risk"; `/mcp` OAuth requires `https://` or `localhost`; MCP event buffer is in-memory (latest 1,000 milestones), so events are lost on server restart; "Never run the server as root". — [T3 outside-agents doc](https://github.com/pingdotgg/t3code/blob/main/docs/user/outside-agents.md), [T3 remote-access doc](https://github.com/pingdotgg/t3code/blob/main/docs/user/remote-access.md)
- Shelley has "no built-in authorization or sandboxing"; protection comes from the exe.dev proxy or `-require-header`. — [shelley README](https://github.com/boldsoftware/shelley), [cmd/shelley/main.go](https://github.com/boldsoftware/shelley/blob/main/cmd/shelley/main.go)

### Inferences

- Harnesses that reuse a user's own signed-in agent on the user's own machine (T3 Code, Amp runners, local CLIs) sidestep the vendor API-key requirement, but a hosted assistant offering "log in with your Claude subscription" to its users falls under Anthropic's stated restriction; an assistant driving the owner's own installation for the owner is a different situation that the quoted sentence does not clearly address.
- Because nearly every cloud API here is alpha/beta/preview, each integration should be isolated behind its own adapter and expected to break.

### Gaps

- I did not read the terms of service of Amp, Cursor, Jules, Devin or exe.dev for automation clauses; no claim is made about them.
- OpenAI's position on using a ChatGPT subscription from third-party programs was not found beyond the CI warning quoted above.
