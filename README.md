<p align="center">
  <img src="apps/web/public/favicon.svg" alt="tiny-agents logo" width="96" height="96">
</p>

<h1 align="center">tiny-agents</h1>

Your own AI assistant, on your own server. tiny-agents is a messenger where
each contact is a bot that can browse the web, run commands, work on a
schedule and remember you, and it asks before it does anything you haven't
allowed.

https://github.com/user-attachments/assets/906ab28e-d438-4205-a03a-6e501a60b9eb

## Why

I built tiny-agents to solve my own problems, and I think everyone should have
a personal assistant they fully control. Your data stays in SQLite files on
your machine, you pick the model provider, and you decide what each bot may do
without asking.

## What a bot can do

- **Ask before acting.** Set how far each bot may go on its own, from only
  when asked to "Do it, tell me". Approve from the web app, a push notification
  or the Android app.
- **Use a real browser and computer.** A bot drives its own Chrome and, on a
  sandbox VM, a full desktop. You can watch live and take over.
- **Run on a schedule.** Routines, in the Scheduled tab of Tasks, run a bot's
  prompt once, daily, weekly or on an interval, and report back.
- **Remember you.** Per-bot memory, and a vault that fills logins and cards
  without the model seeing them.
- **Connect your tools.** Add any remote MCP server.
- **Hand off code.** A bot hands coding work to T3 Code and reports the
  result.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/browser.png" alt="Browser: a bot's Chrome, live"></td>
    <td width="50%"><img src="docs/screenshots/computer.png" alt="Computer: a bot's desktop, live"></td>
  </tr>
  <tr>
    <td>Browser: watch a bot's Chrome live, or take over.</td>
    <td>Computer: a full desktop the bots share with you.</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/terminal.png" alt="Terminal: shells on the sandbox VM"></td>
    <td width="50%"><img src="docs/screenshots/routines.png" alt="Routines run a bot on a schedule"></td>
  </tr>
  <tr>
    <td>Terminal: shells on the sandbox that keep running.</td>
    <td>Routines: run a bot on a schedule.</td>
  </tr>
</table>

## Try it in two minutes

You need Node.js 24 and pnpm 10.

```sh
git clone https://github.com/AshikNesin/tiny-agents.git
cd tiny-agents
pnpm install
TINY_AGENTS_FAUX=1 pnpm dev
```

Open the URL it prints, sign in with `demo@example.com` /
`demo@example.com`, click **New bot**, and say hello. `TINY_AGENTS_FAUX=1`
runs a built-in test model that echoes you, so no API key is needed.

## Use a real model

Restart without the test model:

```sh
pnpm dev
```

Then add a provider in **Settings → Models**: Anthropic, OpenAI, Gemini, any
OpenAI-compatible host or Cloudflare AI Gateway. With no provider set, the app
connects by itself to a [tiny-ai-gateway](https://github.com/AshikNesin/tiny-ai-gateway)
on your tailnet that needs no key.

## Run it for good

- **On your laptop:** `pnpm local` runs the production build and updates
  itself from **Settings → Server**
  ([guide](docs/guides/local-updates.md)).
- **On a server:** `DOMAIN=your.host docker compose --profile https up -d` with the
  [`compose.yaml`](compose.yaml) here. Basic chat needs about 512 MB of RAM.
  See [Self-host](docs/guides/self-host.md) for fly.io, Coolify, resources
  and backups, or deploy on Render or fly.io:
  [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/AshikNesin/tiny-agents)
  [![Deploy on Fly.io](https://img.shields.io/badge/Deploy%20on-Fly.io-7c3aed)](docs/guides/self-host.md#flyio)

The terminal, the desktop and the live browser view need a sandbox VM; you
can [run one in Docker](docs/guides/local-sandbox.md). A server needs only a
few env variables (see [`.env.example`](.env.example) and the
[setup guide](docs/setup-guide.md)). Optional features, such as web search,
Pushover and browser limits, are turned on in **Settings**.

## Android app

The Android app approves requests and chats with your bots from your phone.
It is coming to the Play Store soon; until then,
[download the APK directly](https://release-hub.nesin.io/apps/tiny-agents/download?channel=direct).

## Contribute

See [CONTRIBUTING.md](CONTRIBUTING.md); guides start at
[docs/quick-start.md](docs/quick-start.md). Projects that shaped tiny-agents are in
[CREDITS.md](CREDITS.md).

## License

MIT. See [LICENSE](LICENSE).
