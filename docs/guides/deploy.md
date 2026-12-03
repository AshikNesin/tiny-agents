# Deploying on Node (Railpack: Coolify, Railway)

The Node build is one process: `node dist/server/bundle.js` serves the API and
the built client, applies migrations on boot and runs the job poller. SQLite
lives in a file, so the host needs a persistent disk and exactly one replica.
tiny-agents also runs the pi-durable agent store in the same process (a second
SQLite file) and drives Chromium, so it deploys on Node only; groot's Workers
target does not apply.

## Docker

Each push to `main` publishes an image for amd64 and arm64 to
`ghcr.io/ashiknesin/tiny-agents` (`latest`, the version and `sha-<commit>`;
[`.github/workflows/docker.yml`](../../.github/workflows/docker.yml)). The
[`compose.yaml`](../../compose.yaml) at the repo root runs it with a volume at
`/data`:

```bash
DOMAIN=agents.example.com docker compose --profile https up -d
```

The `https` profile adds Caddy, which gets a certificate for `DOMAIN`.
Without it, the app listens on `127.0.0.1:3000` only, for a proxy you
already run. Open the app at its public URL and make the first account: the
app keeps that URL as `ORIGIN`, which passkeys use. Set `ORIGIN` to choose
it yourself. The image keeps the databases,
uploads and `secrets.json` in `/data`, so keep that volume. To build it
yourself, `docker build -t tiny-agents .`; add `--build-arg CHROMIUM=true` to
run Browser in the container with no sandbox.

## What Railpack detects

| Signal          | Source                                                 |
| --------------- | ------------------------------------------------------ |
| Runtime         | `package.json` → `engines.node` (24.x)                 |
| Package manager | `package.json` → `packageManager` (pnpm 10)            |
| Install         | `pnpm install --frozen-lockfile`                       |
| Build           | `package.json` → `scripts.build`                       |
| Start           | `railpack.json` → `deploy.startCommand` (`pnpm start`) |

`pnpm build` runs Vite (client → `dist/client`) and esbuild (server →
`dist/server/bundle.js`, workspace packages inlined, npm dependencies
external) and copies `apps/web/drizzle` to `dist/server/drizzle`, where the
server's migration lookup finds it next to the bundle. `pnpm start`
boots the bundle with `NODE_ENV=production`; there is no `prestart` step, the
server migrates itself before it listens. `better-sqlite3` and `ssh2` are
native modules installed on the host by `pnpm install`. The image has no
Chromium: Browser runs it on the sandbox VM. To run Browser on this server
with no sandbox, set `RAILPACK_DEPLOY_APT_PACKAGES=chromium` in the build
environment (about 300 MB more image and 450 MB more RAM per page).
CI checks this layout by booting the bundle from a
`pnpm install --prod` copy and waiting for `/health`.

## Coolify

1. **+ New Resource → Application**, pick the repo, **Build Pack → Railpack**.
2. **Persistent Storage**: one volume holding both SQLite files. tiny-agents'
   existing deploy mounts it at `/app/data` and sets
   `DATABASE_URL=file:/app/data/app.db` and `AGENT_DB_PATH=/app/data/agent.db`;
   uploads then live in `/app/data/uploads`. Without those variables
   production defaults to `/data/app.db`, `/data/agent.db` and
   `/data/uploads`, so a volume at `/data` also works. Without a volume the
   data is lost on every redeploy. Set **Container naming** to a consistent
   name (no rolling updates): two processes must never share the SQLite files,
   and pi-durable allows only one process per agent store.
3. **Environment variables** (below).
4. **Deploy.** Point the healthcheck at `/health` (returns 503 while shutting
   down) or `/ready`.

## Production environment

Set these on the host; defaults and the full list are in the
[setup guide](../setup-guide.md#environment-variables).

- **Learned on first setup**: `ORIGIN` (`https://app.example.com`; passkeys
  use its host name). When it is unset, the app keeps the URL of the browser
  that makes the first account in `secrets.json`. A set value wins.
- **Made on first boot**: `JWT_SECRET_KEY`, `ADMIN_AUTH_KEY` (the
  `X-Admin-Auth-Key` header for user management) and `SECRETS_KEY` (seals
  every key you save in the app). When one is unset, the app makes a random
  value and keeps it in `secrets.json` beside `app.db` (the folder of
  `DATABASE_URL`, else `DATA_DIR`). Back the volume up with it: the databases need that `SECRETS_KEY`. Set them yourself to keep
  them in your secret store instead; a set value always wins.
- **Not needed**: `NODE_ENV` (`pnpm start` sets it), `DATABASE_URL`,
  `AGENT_DB_PATH` and `UPLOADS_DIR` (they default onto the `/data` volume;
  tiny-agents keeps the database at `/data/app.db`, the pi-durable store at
  `/data/agent.db`). Do not set `PORT`; the platform injects it.
- **In Settings, not env**: Pushover (Settings → Notifications), and the
  opt-in features with their keys and limits: Sandbox (and its host),
  Browser, Computer, Web search and Voice input (Settings → Features). All
  of them are off on a new install.
- **Optional**: `RP_ID` (only for a parent domain), `CORS_ALLOWED_ORIGINS` (only when another origin
  calls the API), `SENTRY_DSN` and `SENTRY_RELEASE` (see
  [Sentry source maps](./sentry-source-maps.md); Sentry is off unless
  `SENTRY_DSN` is set, and the SDK costs ~50 MB of RSS — see
  [Memory](#memory)).
- **Behind a reverse proxy** (Coolify's Traefik, Railway's edge, the exe.dev
  HTTPS proxy): the server reads `X-Forwarded-For` only from a trusted proxy.
  By default that is loopback and the private networks, which covers a proxy
  on the same host or Docker network. If the request log shows one `ip` for
  every client, that address is your proxy and is not trusted: add it to
  `TRUSTED_PROXIES`. Setting the variable replaces the default. If clients
  can reach the port directly from a private network, set the proxy's exact
  address, or `none` when there is no proxy. The `fc00::/7` default also
  trusts a Tailscale peer (`fd7a:115c:a1e0::/48`) that reaches the server
  directly, the same exposure as a peer on a `192.168` LAN. Rate limits
  count an IPv6 client by its /64, the block one host usually holds.

To keep vault items in 1Password, create two 1Password service accounts
limited to one dedicated vault (read-only, and read and write) and set
`OP_SERVICE_ACCOUNT_TOKEN` and `OP_SERVICE_ACCOUNT_ADMIN_TOKEN`. The app talks
to 1Password through its SDK, so there is no second service to deploy (see
the vault guide's [1Password section](../features/vault.md#1password)).

The server refuses to start in production when a value is wrong, and lists
what is wrong. `ADMIN_AUTH_KEY` is in `secrets.json` when the app made it.
tiny-agents' own variables (sandbox, models' vault key, browser, computer) are listed in
`.env.example`. To run the sandbox on an AWS Lambda MicroVM instead of a VM of
your own, see [the MicroVM sandbox guide](./microvm-sandbox.md).

## Upgrading from the Prisma build

The first boot of this build on a database from the Prisma era renames it to
`app.db.prisma-backup-<time>` (next to it, on the volume) and copies every
row into the new layout: users, passkeys, bots, past chats, skills,
connections, messages, tasks, vault items and audit events, uploads,
routines and their runs, memories, the notification log and the key-value
settings. Routines re-arm their next run on boot. Old bcrypt passwords keep
working and are re-hashed on the first sign-in. Files the old build kept in
`./local/uploads` are copied to the new uploads folder if they are still
there. Keep the backup until you have checked the app.

## First user

`pnpm db:seed` is for local development. In production, open the app: while
the database has no users, `/login` sends you to `/setup`, where you create the
first account and are signed in as it. Once any user exists `/setup` redirects
to `/login` and `POST /api/v1/auth/setup` answers 403.

Further users (or a scripted first one) go through the admin API:

```bash
curl -X POST https://app.example.com/api/v1/auth/users \
  -H "Content-Type: application/json" \
  -H "X-Admin-Auth-Key: $ADMIN_AUTH_KEY" \
  -d '{"email":"you@example.com","password":"a-long-password","name":"You"}'
```

## Memory

`@sentry/node` is imported only when `SENTRY_DSN` is set, so an instance
without error reporting never loads the SDK. Measured on the production
bundle (`node dist/server/bundle.js`, Node 24, macOS, SQLite on a local
disk; averages over several runs, RSS of the node process, idle → after
2,000 light requests at high concurrency):

| Configuration    | RSS idle | RSS after load |
| ---------------- | -------- | -------------- |
| No `SENTRY_DSN`  | ~183 MB  | ~248 MB        |
| `SENTRY_DSN` set | ~234 MB  | ~298 MB        |

Treat these as ballpark: RSS varies with platform (Linux reports less than
macOS for the same workload), Node version and allocator behaviour (±5% run
to run here).

### Small instances

A small server (for example a fly.io free machine with 256 MB) runs chat,
bots, routines, tasks and memory. Keep these off:

- **Every switch in Settings → Features.** They start off on a new install.
  Browser starts Chromium on this server when no sandbox is set (hundreds of
  MB); Voice input loads a speech model of about 730 MB on first use; Sandbox
  and Computer need a separate VM.
- **`SENTRY_DSN`** unset (saves ~50 MB).

The only env you need is the [production environment](#production-environment) list.
Then cap the heap:

`pnpm start` and the Docker image already run Node with
`--max-semi-space-size=2 --optimize-for-size`. On Node 24 this cuts the memory
peak at boot from about 300 MB to about 135 MB, and boot takes about 0.2 s
longer.

Node sizes its default heap from the memory it sees on the host, not from a
container limit, so on hosts with a small memory quota also cap the old space.
`NODE_OPTIONS` replaces the Docker image's value, so keep the other flags:

```bash
NODE_OPTIONS="--max-old-space-size=160 --max-semi-space-size=2 --optimize-for-size"
```

- `--max-old-space-size` caps the JS heap and forces earlier GC. Leave
  headroom for memory outside the heap (native addons, buffers, the job
  poller). On a 256 MB instance, 160 is a reasonable starting point.
- `--max-semi-space-size` shrinks the young generation, trading more frequent
  minor GCs.
- `--optimize-for-size` makes V8 prefer less memory over speed.

### Why not pointer-compressed Node

[V8 pointer compression](https://v8.dev/blog/pointer-compression) would cut
heap usage further, but it needs a custom Node build
([`platformatic/node-caged`](https://hub.docker.com/r/platformatic/node-caged))
on which `better-sqlite3` segfaults — its native binding assumes stock
Node's heap layout. Supporting it would mean a different SQLite driver and
Node 26; revisit if either changes.

## Notes

- **Uploads** go to `uploads/` beside the database in production and to
  `./local/uploads` otherwise. Set `UPLOADS_DIR` to move them.
- **Graceful shutdown**: on `SIGTERM` the server flips `/health` to 503, waits
  two seconds for the load balancer, stops the job poller (waiting for the
  in-flight tick), closes the listener and exits.
- **Scaling**: one replica. The poller, the SQLite files, the agent store and
  in-memory rate limits all assume a single process.
- **Cron jobs**: schedules live in the database (`POST /api/v1/jobs/schedule`)
  and survive redeploys.
- **Heroku-style buildpacks** that set `NPM_CONFIG_LOGLEVEL=error` hide pnpm
  lifecycle output; set it to `notice` to see why a build step failed.
