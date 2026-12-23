# 0081: An outside assistant borrows a bot's tools over MCP

- Status: **accepted**
- Date: 2026-12-11

## Context

The owner uses other assistants (Grok, Claude, ChatGPT) next to tiny-agents and
wants them to use tiny-agents' browser, vault and other tools. Each of those
assistants brings its own model. What it lacks is the owner's logged-in browser
profiles, secrets and connected accounts, which tiny-agents already holds
behind the tool gate (`packages/agent/src/gate.ts`).

The MCP endpoint, its OAuth server and API keys already ship
(`docs/features/mcp.md`), with one tool, `whoami`. `harnessTools`
(`packages/agent/src/harness-host.ts`) already lets a model that runs
elsewhere list a bot's tools and run one through the gate; it was written for
the Claude Code harness (ADR 0060).

The caller is authenticated but not trusted. We know which assistant it is and
that the owner connected it. Its model reads pages and messages we never see,
so no single request is assumed to be what the owner wanted.

Issue 778 holds the longer design discussion.

## Decision

1. **An MCP client goes through the harness tool surface.**
   `AgentRuntime.toolSurface(selection)` exposes it. No tool is rewritten for
   MCP, so no gate rule needs a copy.
2. **A connection acts as one bot.** The `assistants` plugin
   (`apps/web/src/core-plugins/assistants/`) binds a connection, one OAuth client
   or API key of one user, to a bot the owner picks. That bot's tool
   permissions are the assistant's permissions. A connection with no bot gets
   `whoami` only.
3. **Each connection has its own conversation**, created on its first call and
   owned by its bot through `ownsConversation`. Moving the connection to
   another bot starts a new one, so a grant never follows it.
4. **That conversation's owner is of kind `outside`**
   (`apps/web/src/server/api/bots/bots.owner.ts`). It is
   attended, because the owner can approve, and it is never an owner turn. So
   owner-only tools refuse (ADR 0067), and the vault asks on every use with no
   standing grant, as it does in a chat shared with guests (ADR 0079).
5. **Tools are listed one to one.** Tools that are off, owner-only or
   chat-only are not listed, and neither is the `questions` toolkit, because
   the conversation has no chat to show a question in. Auto-review is off for
   it and nothing turns yolo on.
6. **Approvals are answered in tiny-agents**, through the plugin's routes. A
   call waits for `CALL_WAIT_MS`
   (`apps/web/src/core-plugins/assistants/server/assistants.service.ts`). After that the
   assistant gets text telling it to ask the owner and call again with the same
   arguments. The call itself keeps waiting, and the repeat call picks up its
   result, so the tool runs once.
7. **Plugins add MCP tools through `mcpTools`** on their surface
   (`apps/web/src/server/plugins.ts`); `createMcpServer` asks each plugin.

## Why these shapes

- **The tool surface, not hand-written MCP tools.** A hand-written tool that
  calls the browser or vault service is a second door into the same room. Every
  rule in the gate would need a copy, and a missing copy fails silently.
- **A bot, not a new permission screen.** The gate already asks which bot owns
  a conversation for permissions, vault items and the browser profile. A second
  permission model would be the largest part of the work and would drift.
- **Not OAuth scopes per toolkit.** The client chooses which scopes to request.
  Here the owner should choose. Toolkits also come from plugins, so the list of
  scopes would never be fixed.
- **Not `find_tools` and `call_tool`** (ADR 0080). Inside the app they protect
  our own prompt cache. Outside they hide every action behind one name, so the
  assistant's own permission screen cannot tell reading a page from filling a
  password.
- **Not MCP elicitation for approvals.** A yes collected through the assistant
  proves nothing, since the assistant is the party that may have been steered.
- **A new owner kind, not `unattended`.** A routine run is unattended: a tool
  that must ask is refused. Here the owner is reachable, so asking is the point.

## Left alone, on purpose

- No tool returns a secret value. The vault tools already hand out handles and
  fill through trusted sinks (ADR 0058).
- No local stdio server, MCP resources or prompts.
- Delegating a whole task to a bot (`ask_assistant`) is later work. The plugin
  channel's `send` delivers as the owner, which would turn an outside model's
  text into an owner turn.
- Calls on one connection are not queued behind each other. A queue would make
  one call that waits for approval block every other call.

## Consequences

- After a login the assistant reads the page, so that page's content reaches
  the assistant's provider. Connecting an assistant to a bot accepts that for
  the sites that bot can reach.
- An assistant's bot needs a model that is set up, though no model runs:
  `createConversation` refuses a bot whose model is missing.
- A call that is waiting for approval is held in memory. A restart drops it;
  the assistant's repeat call starts it again and asks again.
- The approval reaches the owner through Settings → MCP, not through the push
  and Android cards a bot's own chat uses. Those are tied to a bot's chat.
- The gate's cap on tool calls per reply (`RUN_TOOL_CALL_LIMIT`) counts a
  connection's calls per hour.
