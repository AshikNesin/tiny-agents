# Use your Claude subscription (experimental)

This path lets a bot answer on a Claude Pro or Max subscription through
Claude Code. tiny-agents installs and runs Claude Code on your **sandbox**
(the VM or local container the browser and terminal already use). You turn
it on and sign in once. Claude Code holds the login on the sandbox;
tiny-agents never reads, stores or refreshes it.

**This can still put the Claude account at risk.** Anthropic's terms
restrict how subscription access is used, and they have blocked
third-party apps that impersonate Claude Code or relay its requests.
Read [what this project will not do](#what-this-project-will-not-do)
before you turn the engine on. If you are unsure, don't add a Claude plan
account; use an API-key provider instead.

## Turn it on

You need a sandbox: `SANDBOX_HOST` (the Tailscale VM) or the local
container from `pnpm sandbox:up` ([local sandbox](guides/local-sandbox.md)).
Claude Code is an opt-in plugin: set `PLUGINS=claude-code` and restart.
Without it, Claude plan models show "its plugin is off" and no bot can use
them, the Code page has no Claude Code harness, **Check models** says the
plugin is off, and **Sign in to Claude** is refused. Settings hides the
Claude plan from **Add models**, and a saved Claude plan account says the
plugin is off in place of its sign-in and settings.

1. In **Settings → Models**, choose **Add models**, kind **Claude plan**,
   **Check models** and **Connect**. No key and no restart.
2. Open **Settings → Models → Claude plan**. On first use the app installs Node,
   the Agent SDK and Claude Code on the sandbox (a minute or two; the
   local container has them preinstalled). The card shows the progress.
3. Choose **Sign in to Claude**. A terminal tab opens and types
   `claude auth login`. Open the link it prints, approve, and paste the
   code back into the tab. The card then shows "Signed in to Claude (max)".
4. Choose **Check again** (on the Claude plan box or the account's refresh
   icon). The app asks Claude Code on the sandbox which models your plan
   offers and saves each one under its full id (`claude-opus-5-5`), named from
   pi-ai's catalog. Nothing is hardcoded: the account has no models until
   Claude Code lists them, and a new model is added on the next check. The
   Code page's Claude Code picker offers the same models.
5. Give a bot one of the Claude plan account's models (labelled "uses your
   Claude plan").

That's all. There is no URL, token, unit file or Tailscale serve to set
up. The login survives restarts of the app and of the sandbox.

### What the app does on the sandbox

All of it under one directory: `/opt/tiny-agents/claude-worker` in the
local container image, `~/.tiny-agents/claude-worker` on a VM.

- Installs Node when the sandbox has no Node 20+ with npm (an official
  build from nodejs.org, no apt, no sudo), then the pinned
  `@anthropic-ai/claude-agent-sdk`, `@anthropic-ai/claude-code`, `ws` and
  `zod`.
- Uploads the worker (one bundled file) and starts it on
  `127.0.0.1:8765` inside the sandbox with a random 32-byte token it
  creates there (0600). It is restarted when the app's bundle changes or
  the process is gone (a sandbox reboot), on the next turn.
- Connects to it through an SSH tunnel over the sandbox's existing SSH
  endpoint. Nothing is published on the network.
- Links `~/.local/bin/claude` to that CLI when the sandbox has no `claude`
  of its own, so a terminal tab can run it.

Logs are in `worker.log` in that directory.

## What this project will not do

- It will not read the Keychain, Claude Code's credential file, or an
  OAuth token. The login is `claude auth login`, which you complete in
  Claude Code's own prompt; the app only opens the terminal tab. It reads
  `claude auth status` for `loggedIn` and the plan name, nothing else.
- It will not set `ANTHROPIC_BASE_URL` or proxy an Anthropic request.
  There is no turn relay. The official Agent SDK drives the unmodified
  `claude` binary. The launcher unsets `ANTHROPIC_API_KEY`,
  `ANTHROPIC_AUTH_TOKEN`, `ANTHROPIC_BASE_URL` and the Bedrock, Vertex and
  Foundry flags before the worker starts, and the worker refuses them too.
- It will not spoof the Claude Code client. If any model-provider value
  contains an `sk-ant-oat` token, tiny-agents refuses to boot. pi-ai
  impersonates Claude Code when it sees one.
- For bot chats it will not run Claude Code's own tools. The worker starts
  bot sessions with `tools: []`, `strictMcpConfig: true`,
  `settingSources: []`, and `CLAUDE_CODE_MAX_RETRIES=0`. A tool call comes
  back to tiny-agents, through the same Tool gate as any other bot (its
  permissions, vault cards, YOLO mode, auto-review, approval counts and
  result redaction, [ADR 0014](./adr/0014-tool-gate-and-engine-seam.md)), and
  the result is returned. Claude Code does not execute it.
- The Code page's Claude Code harness is the one exception, by design
  ([ADR 0012](./adr/0012-claude-code-coding-mode.md)). Its coding sessions
  run Claude Code's own tools in the thread's working directory on the
  sandbox. Claude Code's own permission modes decide what asks (edits are
  accepted by default; commands ask), and the Code page shows the approval
  cards. The same login and override rules apply. See
  [Code](./features/code.md).

The login lives in the sandbox user's home, as any other login you make
there does. Bots that run commands on the sandbox run as that user, so
treat the Claude login like any other login you keep on the sandbox.

## How turns flow

A Claude plan model (the picker labels these "uses your Claude plan") runs
on the `claude-code` engine, which the claude-code plugin installs through
the runtime's harness socket (`claudeCodeHarness` from
`packages/claude-code`, ADR 0060). That package is built like a third-party
plugin: it writes its transcript and state through the host's store and runs
every tool through the host, so approvals and hooks apply as on any bot.
Every other bot stays on the pi-durable harness.

The transcript lives in the agent store (`agent.db`), in the bot's own
durable conversation ([ADR 0018](adr/0018-claude-plan-transcripts-are-durable-entries.md)).
A send is admitted as a `claude.user` entry and the send returns; sending
the same request id again does not add it twice. Turns run one at a time per
chat: a message sent while Claude replies waits above the composer, where you
can withdraw it, and the next turn answers it. Claude Code cannot take a
message into a running turn, so a steer waits too. The reply streams in
memory and is written as a `claude.assistant` entry when a tool call finishes
and when the turn ends. **Stop** ends the turn once, as stopped, and
withdraws the waiting messages; nothing the worker sends for that turn
afterwards changes it. A turn does not survive an app restart: its message
then reads as unanswered, or its reply as cut off.

The app opens one WebSocket to the worker, through the same Worker
connection (`@tiny-agents/claude-worker/client`) the Claude Code harness
uses. The worker keeps one Claude Code `query()` per conversation and
feeds later turns with `streamInput()`. After a restart it passes
`resume: sessionId`. The socket pings every 20 seconds and closes after 60
seconds of silence. Reconnect waits from 1 second up to 30 and finds the
worker again each time (the tunnel's local port can change, and a worker
that is gone is started again). Events carry a per-session sequence
number; the worker keeps about 1000 of them so a reconnect continues.
The worker's `welcome` carries a boot id: when it changes, the worker
restarted, and a turn it was running ends with "The Claude worker
restarted" instead of waiting forever. Send the message again; the
conversation resumes the same Claude session. A turn still waiting to be
sent goes to the new worker. Tool calls are idempotent on `tool_use_id`. A tool result that
does not arrive in 120 seconds becomes an error result, except while the call
waits for you (an approval, a question, a sign-in form): the app tells the
worker so every 30 seconds and the timer starts over. Stop ends the Claude
Code process with the turn; the next message resumes the session. An idle Claude
process is evicted after 15 minutes. A process older than 6 hours is
recycled and resumed. At most two Claude processes are live, and one turn
runs at a time. Those timings are the defaults; the `CLAUDE_WORKER_*`
variables in [config](reference/config.md) override them.

If Claude Code reports a rate limit with status `rejected`, error code
`credits_required`, or `isUsingOverage` (that last field is undocumented
and only checked when it is present), the turn pauses and is not retried.
Your message stays in the chat with the pause under it.

A turn sent before you sign in pauses with the sign-in hint.

Before this transcript moved into the agent store, the app kept it in
`<agent.db>.claude.json`. On the first start after the upgrade the app
imports that file into the store once and renames it `.claude.json.imported`.
A file it cannot read is left where it is and logged.

## Kill switch

The Claude plan account is the switch ([ADR 0016](adr/0016-models-are-owner-data.md)).
Its state is read on each turn: **Disable** it in Settings → Models and the
app stops sending turns; **Enable** it and they resume. The worker can keep
running.

The account's **Fallback model** chooses what a refused or unreachable turn
does:

| Fallback   | Behaviour                                                   |
| ---------- | ----------------------------------------------------------- |
| None       | Default. The chat shows an error and nothing is sent.       |
| A pi model | The turn is sent to that model, on its own account and key. |

A fallback spends that account's key, not the subscription. The conversation then stays on the
pi transcript. Turns already completed on the subscription remain in the
worker's session and are not replayed into that transcript.

## Max turns

Each tool call Claude makes is one turn of Claude Code's `maxTurns`, so a
browser task can take dozens in one reply. The account's **Max turns** sets
the limit (1 to 1,000; blank: 100). It is read on each turn, so a change needs
no release: the next message restarts an idle Claude process with the new
limit and resumes the same conversation. A reply that runs out stops with
"Reached maximum number of turns" and says where to raise it.

**No limit** is opt-in: Claude Code then runs without `maxTurns`, and a reply
goes on until it finishes, the plan's usage limit pauses it, or you stop it.
The worker runs one Claude reply at a time, so a reply stuck in a loop holds
up the other Claude plan chats until you stop it. Routines have no one
watching to stop them.

## Max plan, without this engine

If you only want Claude models on API keys, do not use this
engine and do not paste a Claude Code token anywhere. Create a normal
console API key that spends Max-plan API credits or usage credits. Add it
as an Anthropic account in **Settings → Models**, or store it as the
Anthropic BYOK secret in Cloudflare AI Gateway and add the gateway account
there instead.

## Manual smoke test

CI does not call Anthropic. Run this once on a fresh sandbox before you
point a real bot at it.

1. Add the Claude plan account and **Disable** it, give a bot one of its
   models and send. The turn pauses (or goes to the fallback model, if you
   set one). Nothing is installed on the sandbox.
2. **Enable** the account. Settings → Models → Claude plan shows "Installing", then
   "not signed in".
3. Sign in from the card. The terminal tab runs `claude auth login`; after
   it, the card shows the plan.
4. On the sandbox, `ss -ltnp | grep 8765` shows `127.0.0.1:8765` only.
   From another machine the port is closed.
5. Send again. The reply streams. Claude Code's own shell and edit tools
   do not appear; a tiny-agents tool asks you before it runs.
6. Kill the worker on the sandbox (`pkill -f claude-worker/worker.mjs`).
   The next turn starts it again and resumes the same Claude session.
7. Search the tiny-agents host for `sk-ant-oat`. The app database, the
   agent store, and any `.claude.json.imported` file must not contain one.
