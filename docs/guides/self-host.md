# Self-host tiny-agents

Run your own tiny-agents on one small server. You need Docker, a persistent
disk and a public URL. Nothing else is required: the app makes its own
secrets on first boot, learns its URL when you make the first account, and
every optional feature is off until you turn it on in **Settings →
Features**.

## What it needs

Measured on the production build (Linux, one process, SQLite on local disk):

| Setup                                | RAM                                                     | Disk                                  |
| ------------------------------------ | ------------------------------------------------------- | ------------------------------------- |
| Basic: chat, bots, routines, tasks   | about 125 MB idle in Docker, about 260 MB under load    | image about 260 MB, data from 1 MB    |
| + Browser on this server, no sandbox | Chromium adds about 450 MB for one page, 650 MB for two | about 300 MB more (Chromium)          |
| + Voice input                        | about 730 MB more while it transcribes (estimate)       | 731 MB model, downloaded on first use |
| + Sandbox, Computer                  | almost nothing here: they run on a separate VM          | on the VM                             |
| + Web search                         | nothing extra: it calls the TinyFish API                | none                                  |
| + Voice calls (OpenAI or Deepgram)   | nothing extra                                           | none                                  |
| + Voice calls (your own pi-speech)   | about 1 to 1.3 GB, on whichever machine runs pi-speech  | 1.1 GB of models there                |

So:

- **Basic:** 512 MB RAM and one shared vCPU. 256 MB works with the heap cap
  in [Small instances](./deploy.md#small-instances), with little headroom.
- **With Browser on the server:** 1.5 to 2 GB.
- **With Voice input:** 2 GB or more.
- **A sandbox VM with Computer:** 2 vCPU and 8 GB run two desktops.

### Node build

The Docker image runs on
[Platformatic's Node build](https://blog.platformatic.dev/we-cut-nodejs-memory-in-half)
with V8 pointer compression, which roughly halves the V8 heap. It is not an
official Node release, and each V8 heap has a 4 GB limit. To build on official
Node instead:

```bash
docker build --build-arg NODE_IMAGE=node:24-bookworm-slim -t tiny-agents .
```

See [ADR 0075](../adr/0075-docker-image-on-pointer-compression-node.md).

## Docker

1. Copy [`compose.yaml`](../../compose.yaml) to your server.
2. Point your domain's DNS at the server, then start the app with HTTPS:

   ```bash
   DOMAIN=agents.example.com docker compose --profile https up -d
   ```

   The `https` profile adds Caddy, which gets a certificate for `DOMAIN` and
   serves the app on ports 80 and 443. Put `DOMAIN=agents.example.com` in a
   `.env` file beside `compose.yaml` to keep it for later runs.

3. Open the app at the URL people will use. With no users yet, it sends you
   to `/setup`, where you make the first account. The app keeps that URL as
   `ORIGIN`, which passkeys use. To choose it yourself, put
   `ORIGIN=https://agents.example.com` in a `.env` file beside
   `compose.yaml` before step 2, or run `docker compose up -d` again after
   you add it.
4. Add a model in **Settings → Models**. If the server is on your tailnet and
   a [tiny-ai-gateway](https://github.com/AshikNesin/tiny-ai-gateway) there lets
   your machines call without a key, the app finds and connects it by itself
   while no provider is set. Delete that provider and it stays away.

Already have a proxy (Traefik, Coolify, your host's)? Leave out
`--profile https`: the app listens on `127.0.0.1:3000` only. Run one app
container only: SQLite and the job poller assume one process.

**Update:** `docker compose --profile https pull && docker compose --profile https up -d`. The app migrates
its database on boot.

## Render

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/AshikNesin/tiny-agents)

The button reads [`render.yaml`](../../render.yaml): the published image, one
instance and a 1 GB disk at `/data`. Render serves it over HTTPS on an
`onrender.com` address. A disk needs a paid instance type (Starter or up).

## fly.io

fly.io has no one-click button. With
[`flyctl`](https://fly.io/docs/flyctl/install/) installed and signed in, one
command does it:

```bash
fly launch --from https://github.com/AshikNesin/tiny-agents --name my-tiny-agents
```

Pick your own app name for `--name`, and say yes when it asks to copy the
configuration. It
reads [`fly.toml`](../../fly.toml): the published image, a 1 GB volume at
`/data`, a health check on `/health`, and a 256 MB machine with the heap cap
from [Small instances](./deploy.md#small-instances). Set `memory` to 2 GB
before you turn on Voice input. Browser needs a sandbox VM, or an image built
with Chromium and 1.5 to 2 GB.

Keep one machine: do not scale it out.

## Coolify, Railway and other Node hosts

Railpack builds the repo with no Dockerfile. See [Deploy on Node](./deploy.md).

## Sandbox on the same server

Terminal, Browser and Computer run on a sandbox: a Linux machine with a
desktop. To run it next to the app, also copy
[`compose.sandbox.yaml`](../../compose.sandbox.yaml) and start both files:

```bash
docker compose -f compose.yaml -f compose.sandbox.yaml --profile https up -d
```

The app writes its SSH key where the sandbox reads it, so there is no host,
key or Tailscale to set up. Then turn on **Sandbox** and **Computer** in
**Settings → Sandbox**, and **Browser** in **Settings → Browser**. Plan for 2 vCPU and 8 GB of RAM in all
for two desktops, and about 3 GB more disk for the sandbox image. To keep the second
file for later runs, set `COMPOSE_FILE` in the `.env` file to `compose.yaml` and
`compose.sandbox.yaml`, joined by a colon.

## Turn on features

Open **Settings → Features**. Each switch shows its own settings:

- **Sandbox** (in **Settings → Sandbox**): a Linux VM where bots run commands and the terminal opens.
  With [`compose.sandbox.yaml`](#sandbox-on-the-same-server) it is set
  already. For a VM of your own, set its host, and reach it over Tailscale
  SSH or add the SSH key the card shows to `~/.ssh/authorized_keys` on the
  VM.
- **Browser** (in **Settings → Browser**): runs on the sandbox VM. With no sandbox, the server needs
  Chromium, and the published image has none. Build your own with
  `docker build --build-arg CHROMIUM=true -t tiny-agents .`, then set
  `image: tiny-agents` in `compose.yaml`.
- **Computer** (in **Settings → Sandbox**): a desktop on the sandbox VM.
- **Web search:** paste a TinyFish key.
- **Voice input:** a mic in the composers.
- **Voice calls:** talk to a bot in real time. Pick who does the speech in
  **Settings → Features**: OpenAI GPT-Live, with an account on
  `api.openai.com` from **Settings → Models**; Deepgram, with its API key; or
  your own pi-speech server, below.

### Voice calls on your own server

[pi-speech](https://github.com/badlogic/pi-roam-voice/tree/main/speech) hears
and speaks on a CPU, so call audio goes to no voice company. Run it on this
machine or on one it can reach. Its voices have their own licence (OpenRAIL-M);
read it before you download them.

```bash
export VOICE_TOKEN=$(openssl rand -hex 32); echo "$VOICE_TOKEN"
HOST=127.0.0.1 PORT=8000 ./pi-speech serve --download --data ~/.cache/pi-speech
```

The first start downloads the models. Then choose **pi-speech** as the voice
provider and save `http://127.0.0.1:8000` with the token. From Docker,
`127.0.0.1` is the container itself: use the host's private or Tailscale
address, and set `HOST` to match. An address on the internet needs `https`.

## Back up

**Settings → Server → Download backup** saves all of it as one zip, after
you confirm it's you. To restore, stop the app, unzip the file into the
`/data` volume and start it again.

Everything lives in the `/data` volume: `app.db`, `agent.db`, `uploads/`,
`secrets.json` and `speech/` (the Voice input model). Back up the whole folder. `secrets.json` holds the
`SECRETS_KEY` that opens every key saved in the app, so a backup without it
cannot read those keys. To keep the secrets in your own secret store
instead, set `JWT_SECRET_KEY`, `ADMIN_AUTH_KEY` and `SECRETS_KEY` in the
environment; a set value always wins. Copy the values from `secrets.json`:
a new `SECRETS_KEY` cannot read the keys saved under the old one. To change
it, follow the rotation steps in [Vault](../features/vault.md).
