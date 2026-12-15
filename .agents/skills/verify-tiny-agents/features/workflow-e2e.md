# Workflow: set up an agent end to end

This is the way an owner builds a working agent: create a bot, give it a skill, keep an API key in the vault, connect an MCP server that authenticates with that vault key, link the connection to the bot, and schedule a routine for it. The routine then runs by itself, and the bot's reply shows in its chat as the bot's message under the routine's name. Like any new message it marks the bot unread, but because it needs nothing from the owner it raises no waiting signal (tab title count, favicon badge). A question from the bot still does. After a reload the skill, the connection and its tools are all still wired to the bot.

## Sub-features

- `wf-bot`: a bot created from `New bot` (name only: the one-form dialog has no model picker), on the default model `Test Model (faux)`.
- `wf-skill`: a skill created from `New skill` and attached with checkbox `Use <skill> with <bot>`.
- `wf-vault-key`: a local vault `API key`; saving it needs no step-up. Its handle is taken from the name. Under `Activity`, the item later shows `used · mcp` with target `mcp:<slug>`.
- `wf-connection`: an `Add connection` with `API key or header`. A key typed into the dialog is refused by the server (`Test failed`, status `error`). Once the header points at the vault item, `Reconnect` connects and lists the tools. Neither the page nor the API ever contains the key.
- `wf-link`: checkbox `Use <connection> tools in <bot>` links the connection. The bot's `connectionIds` and the `mcp:<slug>` capability (`mcp__<slug>__echo|reset`) follow.
- `wf-routine`: a `Once` routine for the bot in `Asia/Kolkata`, 1–2 minutes ahead, that the one-minute `routines-tick` fires on its own (`schedule:delivered`); its reply appears in the chat as the bot's message (the routine's name, then `Echo: [Routine "…` with the prompt), with no `routine-runs` card.
- `wf-attention`: once the run is delivered the bot is `unread` and the sidebar row is named `<bot>, unread` with an `Unread` dot, while the tab title has no `(N)` and the favicon is `/favicon.svg`. Opening the chat reads it. In the same chat, `/ask` shows `(1)`, `1 question for you` and a badged favicon, and answering clears all three (features/notifications.md).
- `wf-wired`: after a reload, the API shows the skill, the connection (`connected`, `secretRef`) and its tools on the bot. `Edit <bot>` has `Assign <skill>` and `Enable <connection>` on, the Connections list shows `2 tools · used by 1 bot`, and `Recent runs` has the `schedule` run that `sent you a message`.

## How to get to it (user POV)

- Bot: `New bot` on `/chats`. Skills, Vault, Connections: sidebar link `Settings` (the gear) → the matching link in `Settings sections`. Routines: Home's `Scheduled` tab (`/tasks?tab=scheduled`).
- The bot's settings: `<bot> actions` → `Edit bot` → `What it can reach` (skills and connections).

## Driving it with ta-verify

Preconditions:

- A baseline run, doctor OK, signed in, with `SECRETS_KEY` set (every run has one) and Pushover `not_configured`; the journey checks this first.
- The journey starts its own **real MCP server**, the same way `connections.mjs` does: the app's `@modelcontextprotocol/sdk`, resolved from `packages/agent`, with stateless Streamable HTTP on `127.0.0.1:<free port>/mcp` and tools `echo` and `reset`. It accepts only `x-api-key: wf-vault-<stamp>-K3y`, the vault value. Nothing else is set up through the API: every row is created in the UI.
- One login and one vault step-up, when the connection is saved (cleanup steps up again through the API).

- **Bot.** `New bot` → `Name` `WF Bot <stamp>` → `Create bot`, then read the row back from `GET /bots`.
- **Skill.** `Skills` → `New skill` (`wf-skill-<stamp>`) → `Create skill` → checkbox `Use <skill> with <bot>` → the bot's `skillIds` include it.
- **Vault.** `Vault` → `New item` → `API key`. Set `Name` to `WF key <stamp>`, fill `Key` and `Website or API host` (`127.0.0.1`); under `More options`, `Handle` is `wf-key-<stamp>`. Press `Save`: no step-up. You land on `/vault/items/<handle>`, where Activity shows only `created · vault_ui`.
- **Connection.** `Connections` → `Add connection`: Name `WF MCP <stamp>`, the URL, `API key or header`, `Secret` set to a typed key → `Test connection` → `Test failed` (the console logs a 400 for this) → `Save` → toast `Connection added`, and the status polls to `error`. API only: `PATCH /connections/<id> { secretRef: <handle> }`. Then reload → `Reconnect` → toast `Connected · N tools`; the status polls to `connected`, the server saw the vault value, the API row shows `hasSecret` and `secretRef`, the links `echo` and `reset` appear, and no read contains the key.
- **Link.** Check `Use <connection> tools in <bot>`. The connection's `botIds`, the bot's `connectionIds` and the capability `mcp:<slug>` (both tools) all update. The vault item's Activity shows `used · mcp … mcp:<slug>`.
- **Routine.** Scheduled tab → `New schedule`: the bot, prompt `workflow check <stamp>`, name `wf-routine-<stamp>`, `Time zone` `Asia/Kolkata`, tab `Once`, `Run at` = the next-but-one minute boundary in IST → `Create`. The API shows `action: "ask"`, the zone, `nextRunAt` = the slot and no runs.
- **Before the slot.** Click `Home` in the Primary navigation: title `Home · tiny-agents`, sidebar link named exactly the bot's name, favicon `/favicon.svg`.
- **Delivered.** Poll `GET /routines/<id>/runs` until it returns `[schedule:delivered]`, for up to (time left until the slot) + 150 s; output `Echo: …` with the prompt. The bot list then shows `unread: true, approvals: 0, questions: 0, replying: false` and a preview with the routine's name; the title stays `Home · tiny-agents` and the favicon `/favicon.svg`.
- **Unread, live.** Still on `Home`, without a reload, the sidebar link becomes `<bot>, unread` with an `Unread` dot (within 20 s).
- **Unread, after a reload.** The link is `<bot>, unread` with the `Unread` dot; title and favicon unchanged.
- **Chat.** Click the sidebar row: a paragraph with the routine's name, the `Echo: [Routine "…` reply with the prompt and `(Asia/Kolkata)`, no literal `**`, no `routine-runs` card; the bot list polls to `unread: false` and the link is named just the bot.
- **Signal control.** Send `/ask set up the project` → `question-card`, title `(1) <bot> · tiny-agents`, label `1 question for you`, badged favicon. Answer it (`React`, `Auth`, `Next`, text, `Send answers`): the count and the badge clear.
- **Still wired.** Reload, then check: the routine's message is still there; the API shows the skill and connection on the bot, the connection `connected` with its `secretRef` and its two tools, the capability with both tools, and the routine `done`. In `Edit <bot>`, `Skills` → `Assign <skill>` is on and `Tools` → `Enable <connection>` is on (then `Cancel`). The Connections row shows `2 tools` and `Connected`; opened, `Used by bots` has `Use <connection> tools in <bot>` checked and no other bot checked, and `Recent runs` has the `schedule` + `sent you a message` run.
- **Cleanup** runs in this order: routine, connection, vault item (purged, with a fresh step-up if needed), skill, bot, then the MCP server.
- **Proof.** `ta-verify drive $S/journeys/workflow-e2e.mjs` → `workflow-e2e/skill-attached`, `vault-item`, `connection-refused`, `connection-linked`, `vault-used`, `routine-armed`, `unread-after-run`, `chat-line`, `attention-question`, `bot-wired`, `pages-after-reload`.

## Gotchas

- No UI sets a connection's `secretRef` (features/connections.md), so pointing the header at the vault item is the one step done through the API. The UI's `Reconnect` and the server's own log of received keys prove it took effect.
- A routine's `ask` run happens in its own unattended conversation, so the bot never shows `Replying` and the title count never moves; its final reply is then posted into the main chat (ADR 0086), which updates the bot's last activity and preview and so marks it unread.
- What the faux model cannot show: the routine actually using the skill, calling `mcp__<slug>__echo`, or reading the vault item. The faux model only echoes the labelled prompt, so the proof ends at the pieces being linked to the bot and installed (`mcp:<slug>`). A real tool call from a routine needs a real provider.
- The capability lists full tool names (`mcp__<slug>__echo`), not the server's bare names.
- The fire takes about 100 s, and the whole drive about 3 minutes.
- Chromium reports India's zone as `Asia/Calcutta`, so the journey types `Asia/Kolkata` into `Time zone` rather than pinning the browser's zone.
