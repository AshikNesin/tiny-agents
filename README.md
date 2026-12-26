# tiny-agents

Your own AI assistant, on your own server. tiny-agents is a messenger where
each contact is a bot that can browse the web, run commands, use a desktop,
work on a schedule and remember you. Each bot has an autonomy level, so it
asks before doing anything you haven't allowed. Your data stays in SQLite on
your server, and you choose the model provider.

Watch the [demo video](docs/demo/tiny-agents-demo.mp4).

## Quick start

You need Node.js 24 and pnpm 10.

```sh
git clone https://github.com/AshikNesin/tiny-agents.git
cd tiny-agents
pnpm install
TINY_AGENTS_FAUX=1 pnpm dev
```

Open the URL it prints and sign in with `demo@example.com` /
`demo@example.com`. Click **New bot** and say hello. `TINY_AGENTS_FAUX=1`
runs a built-in test model that echoes you, so no API key is needed.

## Use a real model

Restart with `pnpm dev` (without the test model), then add a provider in
**Settings → Models**: Anthropic, OpenAI, Gemini, an OpenAI-compatible
endpoint or Cloudflare AI Gateway. If no provider is set and your server is
on a tailnet with a [tiny-ai-gateway](https://github.com/AshikNesin/tiny-ai-gateway),
the app finds and connects to it without a key.

## Run it for good

- **On your laptop:** `pnpm local` runs the production build and updates
  itself from **Settings → Server** ([guide](docs/guides/local-updates.md)).
- **On a server:** `DOMAIN=your.host docker compose --profile https up -d`
  with [`compose.yaml`](compose.yaml). Basic chat needs about 512 MB of RAM.
  [Self-host](docs/guides/self-host.md) covers Docker, Render, fly.io, backups
  and resources; [`.env.example`](.env.example) and the
  [setup guide](docs/setup-guide.md) list the environment variables.

The Terminal, Computer and Browser features run on a sandbox VM. You can run
one locally in Docker with `pnpm sandbox:up` (see
[local sandbox](docs/guides/local-sandbox.md)). Optional features such as web
search and voice input are off on a new install and turned on in **Settings
→ Features**.

## Features and docs

Bots can use a browser and a full desktop, keep per-bot memory, fill logins
and cards through the vault without the model seeing them, connect remote MCP
servers, run routines on a schedule, and hand coding work to T3 Code.

- [AI inference](docs/features/ai-inference.md): providers, models, gateways
- [Code](docs/features/code.md): handing coding work to T3 Code or the sandbox
- [MCP](docs/features/mcp.md): connecting tools and letting other apps use bots
- [Vault](docs/features/vault.md): logins, cards, one-time codes and API keys
- [Quick start guide](docs/quick-start.md) and [setup guide](docs/setup-guide.md)

## Screenshots

| Screenshot                                                           | What it shows                                      |
| -------------------------------------------------------------------- | -------------------------------------------------- |
| ![Browser: a bot's Chrome, live](docs/screenshots/browser.png)       | Browser: watch a bot's Chrome live, or take over.  |
| ![Computer: a bot's desktop, live](docs/screenshots/computer.png)    | Computer: a full desktop the bots share with you.  |
| ![Terminal: shells on the sandbox VM](docs/screenshots/terminal.png) | Terminal: shells on the sandbox that keep running. |
| ![Routines run a bot on a schedule](docs/screenshots/routines.png)   | Routines: run a bot on a schedule.                 |

## Android app

The Android app lets you chat with your bots and approve their requests from
your phone. It is on the [Google Play Store](https://play.google.com/store/apps/details?id=io.nesin.tinyagents);
for building it yourself, see [mobile/README.md](mobile/README.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). [CREDITS.md](CREDITS.md) lists projects
that shaped tiny-agents.

## License

MIT. See [LICENSE](LICENSE).
