# Setup guide

Everything needed to run the API, job queue and React client locally and in
production, on Node.

## Prerequisites

- **Node.js 24** (`engines` in `package.json`) and **pnpm**.
- Optional: **portless**, installed globally (`npm install -g portless`). When
  it is installed, `pnpm dev` runs through it to serve
  `https://tiny-agents.localhost`; without it, or with `PORTLESS=0`, the app is
  at `http://localhost:3000`. See [Portless & HTTPS](./guides/portless-https.md).
- Nothing for the database: SQLite ships inside `better-sqlite3`.

## Zero-config development

```bash
pnpm install
pnpm dev
```

Every environment variable has a development default, so no `.env` is needed.
Unset development secrets are generated randomly per process. To override,
copy `.env.example` to `.env` (git-ignored); `pnpm dev`, `pnpm db:seed`,
`pnpm db:migrate` and `entry.node.ts` load it with `process.loadEnvFile` when
present. No account is seeded: on a fresh database `/login` sends you to
`/setup` to create the first user.

## Environment variables

Validated once at boot by `parseEnv()` in `packages/core/src/env.ts`; the same
schema reads `process.env`. Empty strings count
as unset. In production (`NODE_ENV=production`) the development fallbacks
are refused; the app makes its missing secrets and learns `ORIGIN` when a
browser on the same host makes the first account. Set `ORIGIN` yourself for a
scripted setup.

| Variable                                                                                | Dev default                                     | Production                    | Notes                                                                                                                                                                                                 |
| --------------------------------------------------------------------------------------- | ----------------------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                                                              | `development`                                   | `production`                  | `test` is set by the test setup                                                                                                                                                                       |
| `DATABASE_URL`                                                                          | `file:./data/dev.db`                            | `file:/data/app.db` (default) | `:memory:` is accepted. Unset in production, it is `app.db` under `DATA_DIR`                                                                                                                          |
| `UPLOADS_DIR`                                                                           | `./local/uploads`                               | `/data/uploads` (default)     | Uploads folder. Production default sits beside the database                                                                                                                                           |
| `DATA_DIR`                                                                              | unused                                          | `/data` (default)             | Production folder for `app.db`, `agent.db` and `uploads/` when their own variables are unset                                                                                                          |
| `PORT`                                                                                  | `3000`                                          | injected by the host          | Node only                                                                                                                                                                                             |
| `JWT_SECRET_KEY`                                                                        | dev-only fallback                               | made on first boot            | HS256 signing key, ≥ 32 characters. Unset, the app keeps a random one in `secrets.json` beside the database                                                                                           |
| `ADMIN_AUTH_KEY`                                                                        | dev-only fallback                               | made on first boot            | Value of the `X-Admin-Auth-Key` header, ≥ 32 characters in production. Unset, it is in `secrets.json`                                                                                                 |
| `RP_NAME`                                                                               | `Tiny Agents`                                   | optional                      | Passkey display name                                                                                                                                                                                  |
| `RP_ID`                                                                                 | host of `ORIGIN`                                | optional                      | Passkey relying party id; set it only for a parent domain. Under portless see [Portless & HTTPS](./guides/portless-https.md)                                                                          |
| `ORIGIN`                                                                                | `http://localhost:3000`                         | learned in production         | Passkey origin; must be a URL. Unset in production, it is the URL of the browser that makes the first account at `/setup`, kept in `secrets.json`                                                     |
| `CORS_ALLOWED_ORIGINS`                                                                  | empty (reflects the requesting origin)          | comma-separated list          | Only needed for cross-origin callers                                                                                                                                                                  |
| `TRUSTED_PROXIES`                                                                       | loopback and private networks                   | optional; `none` trusts none  | Proxies whose `X-Forwarded-For` names the client for rate limits and logs: IPv4 or IPv6 addresses or ranges. A list replaces the default                                                              |
| `LOG_LEVEL`                                                                             | `debug` (dev) / `info` (prod) / `silent` (test) | optional                      | `trace` `debug` `info` `warn` `error` `fatal` `silent`                                                                                                                                                |
| `SENTRY_DSN`, `SENTRY_RELEASE`                                                          | unset                                           | optional                      | Error reporting through `config.sentry`; see [Sentry source maps](./guides/sentry-source-maps.md)                                                                                                     |
| `SENTRY_ORG`, `SENTRY_AUTH_TOKEN`, `SENTRY_PROJECT`, `SOURCE_COMMIT`                    | unset                                           | build-time only               | Source map upload and the release name; `SOURCE_COMMIT` also names it at run time; not part of `envSchema`                                                                                            |
| `TINY_AIGW_BASE_URL`, `TINY_AIGW_API_KEY`                                               | unset                                           | optional                      | tiny-ai-gateway for `@groot/ai`; the key is optional. Wins over Cloudflare when the URL is set; with no gateway set, an app can [find one on its tailnet](./features/ai-inference.md#on-your-tailnet) |
| `CLOUDFLARE_API_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_GATEWAY_ID`, `DEFAULT_MODEL` | unset                                           | optional                      | Read by app code that builds an `@groot/ai` client; see [AI inference](./features/ai-inference.md)                                                                                                    |

Non-secret settings (rate limits, job tuning, ...) are derived from these in
`packages/core/src/config.ts` and overridden in `apps/web/src/server/config.ts`;
[Config](./reference/config.md#env-vs-config) covers that split and what adding
a variable involves.

The table above covers the core (groot) variables. tiny-agents adds its own:
the secrets key, the sandbox VM, 1Password service accounts, and a few dev and
test switches, each with a comment in [`.env.example`](../.env.example),
validated in `apps/web/src/server/env.ts`. All are optional in development.

Optional features are off on a new install, so a small server runs only chat.
Turn them on with no restart: **Settings → Sandbox** holds Sandbox (with its
host, user and port, and the public half of the SSH key the app makes, to add
to the VM) and Computer (needs Sandbox); **Settings → Browser** holds Browser;
and **Settings → Features** holds Web search and Voice input. Each
switch shows its own keys and limits: the TinyFish key, the browser's private
hosts, language and time zone, the sandbox outbound allowlist, the desktop
size and packages. The bots' time zone is in **Settings → Account**, and the Pushover keys
are in **Settings → Notifications**. On the first boot of a server that ran
before this change, the app turns on Browser and Voice input, Sandbox and
Computer when a sandbox host is set (or was the production default), and Web
search when a TinyFish key is set. Keys are sealed with `SECRETS_KEY`. The list is
`OPTIONS` in `apps/web/src/server/api/options/options.ts`. An old env variable
for one of them (for example `PUSHOVER_API_TOKEN`) still works and wins; the
field then shows it is set in the server environment.

`SECRETS_KEY` seals every key you save. Unset, the app makes one on first
boot and keeps it in `secrets.json` beside the database it unlocks (the
folder of `DATABASE_URL`, else `DATA_DIR`, else `./data` in development). `applyGeneratedSecrets` in
`apps/web/src/server/env.ts` lists what it makes.

Models are not env: add provider accounts and their keys in **Settings →
Models** after first sign-in, with no restart. Keys are kept in the vault.

Log export (optional): send the server's logs to an OpenTelemetry collector
from **Settings → Server** (Log export), or with the standard `OTEL_EXPORTER_OTLP_*`
variables. See [Log export](./guides/log-export.md).

Coding (optional): bots hand coding work to T3 Code once it is set up in
**Settings → Use from other apps** (T3 Code). See [Code](./features/code.md).

Generate secrets with `openssl rand -base64 48 | tr -d '/+=' | cut -c1-48`.

## Local development

```bash
pnpm dev                 # http://localhost:3000, or https://tiny-agents.localhost[:8888] with portless; migrates + seeds first
PORTLESS=0 pnpm dev      # http://localhost:3000 even with portless installed
```

`pnpm dev` runs `scripts/dev.ts`: seed (which applies migrations), then
`tsx watch apps/web/src/server/entry.node.ts`. In development the Node entry
runs Vite in middleware mode, so the client has HMR on the same port as the API.
`GET /health` confirms the API is up.

## Production build (Node)

```bash
pnpm build        # dist/client (Vite) + dist/server/bundle.js (esbuild) + dist/server/drizzle
pnpm start        # node dist/server/bundle.js with NODE_ENV=production
```

The bundle applies pending migrations on boot, serves `dist/client` with an
SPA fallback (hashed assets cached for a year), starts the job poller, and
shuts down gracefully on `SIGTERM` (flips `/health` to 503, waits for the
in-flight job tick). Workspace packages are inlined; npm dependencies and
`better-sqlite3` stay external and come from `pnpm install --prod` on the host.
See [Deploy on Node](./guides/deploy.md).

On your own machine, `pnpm local` does both and keeps the server up to date
from git, with an **Update & restart** button in Settings → Updates. See
[Local updates](./guides/local-updates.md).

## Database

One engine, SQLite, through Drizzle. The schema is TypeScript
(`packages/core/src/database/schema.ts`, `packages/jobs/src/server/schema.ts`,
`apps/web/src/server/db/schema.ts`); migrations are generated SQL in
`apps/web/drizzle/`, applied automatically by the Node server at boot. `pnpm db:generate` writes
a new one from a schema change.

## Background jobs

No broker: the `jobs` table is the queue. The Node entry starts a poller
(`startWorkers()`).
Tuning lives in `config.jobs` ([Config](./reference/config.md)); the API, states and
handler model are in `packages/jobs`.

## Verify the stack

```bash
BASE=https://tiny-agents.localhost   # http://localhost:3000 under PORTLESS=0
EMAIL=you@example.com                # the account you created at /setup
PASSWORD=                            # and the password you chose for it
curl $BASE/health
TOKEN=$(curl -s -X POST $BASE/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}" | jq -r .data.token)
curl -H "Authorization: Bearer $TOKEN" $BASE/api/v1/tasks
```

A `200` with the task list from the last call confirms the API, database and
JWT guard are all working.
