# Assistants

An outside assistant (any MCP client) connects to `/mcp` and uses one bot's tools. The owner picks that bot and answers waiting approvals in Settings → Use from other apps → Assistants. ADR 0081 has the reasons.

## Sub-features

- `assistant-unbound` a new connection lists `whoami` only, and its row says `No bot: it can only see who you are`.
- `assistant-bind` the row's `Bot for <name>` select gives it a bot; the client then lists that bot's tools, without owner-only tools or `ask_owner`.
- `assistant-approve` a tool set to ask shows `Needs approval` and `<name> wants to use <tool>` with `Deny` and `Approve`; `Approve` runs it and the client's call returns.
- `assistant-unbind` choosing `No bot` leaves the client with `whoami` only.

## How to get to it (user POV)

- Settings → `Use from other apps` (`/settings/mcp`). The `Assistants` card is first; `API keys` below it makes a key for a client.

## Driving it with ta-verify

Preconditions:

- Baseline run, doctor OK, signed in. The journey makes its own bot (with `artifact_write` set to ask) and its own API key, and connects the MCP SDK's client to the instance's `/mcp` with that key.

- **Unbound.** `tools/list` is `["whoami"]`; `/settings/mcp` shows the row `<key name> (API key)` with the no-bot line.
- **Bind.** Pick the bot in `Bot for <key name> (API key)`: the row says `No tool calls yet`; `tools/list` has `artifact_write` and `artifact_read`, and has neither `list_tasks` nor `ask_owner`.
- **Approve.** Call `artifact_write` from the client and leave it pending: the row shows `Needs approval` within a few seconds (the card polls). `Approve`: the call returns the artifact, the buttons go, and the row says `Last used artifact_write …`.
- **Unbind.** Pick `No bot`: `tools/list` is `["whoami"]` again.

Journey: `journeys/assistants.mjs`.
