# Quick start

Get the app running, sign in, and add your first feature.

## What's in the box

| Area  | Capabilities                                                                           |
| ----- | -------------------------------------------------------------------------------------- |
| Auth  | JWT login (httpOnly cookie or bearer), passkeys/WebAuthn, admin user management        |
| API   | Hono routers, Zod-validated parsing helpers, `{ success, data }` envelope, Boom errors |
| Jobs  | Table-backed queue with retries, cron schedules, logs and a dashboard                  |
| Data  | Drizzle ORM on SQLite (better-sqlite3), `kv` table                                     |
| Files | Storage adapter: local disk                                                            |
| AI    | Bots on pi-durable with pi-ai models (`packages/agent`)                                |
| Infra | JSON logger with request context, Sentry seam, rate limiting, health probes            |
| UI    | Base UI + Tailwind component kit, layout shell, API client                             |

## 1. Install and run

```bash
pnpm install
pnpm dev
```

`pnpm dev` creates `data/dev.db`, applies migrations, then starts the Node
server with Vite in middleware mode (HMR on the same port). Nothing to
configure: every environment variable has a development default, and unset
development secrets are generated randomly per process. Copy `.env.example`
to `.env` only when you want to override something or keep the same
development secrets across restarts.

The app is served at **`http://localhost:3000`**. If
[portless](./guides/portless-https.md) is installed globally, `pnpm dev` runs
through it instead and serves **`https://tiny-agents.localhost`**
(`https://tiny-agents.localhost:8888` when no portless proxy is already
running; first run asks to trust a local certificate). `PORTLESS=0 pnpm dev`
skips it even when it is installed.

Optional: `pnpm groot:setup` renames the app (package name, `app.name`,
`RP_NAME`) and offers to install portless.

## 2. Sign in

No account is seeded. On a fresh database the app redirects to `/setup`; choose
your email and password there, and the first account becomes an admin. Set
`JWT_SECRET_KEY` and `ADMIN_AUTH_KEY` in `.env` if you want development
sessions and admin API keys that survive a restart.

To create another user, set `ADMIN_AUTH_KEY` in `.env`, then call the admin
endpoint with that key:

```bash
# https://tiny-agents.localhost under portless
curl -X POST http://localhost:3000/api/v1/auth/users \
  -H "Content-Type: application/json" \
  -H "X-Admin-Auth-Key: $ADMIN_AUTH_KEY" \
  -d '{"email":"you@example.com","password":"a-long-password"}'
```

More recipes in [API requests](./reference/api-requests.md).

## 3. Add a feature

Copy the closest feature under `apps/web/src/server/api/` and
`apps/web/src/client/`. `pnpm routes` lists each guarded endpoint with its access tier
(`--json` lists every route), and
`pnpm verify:static` names the fix for each rule a change breaks.

## Commands

`pnpm run` lists every script.

## Production checklist

- [ ] `NODE_ENV=production`
- [ ] Make the first account from the public URL: the app keeps that URL as `ORIGIN` (passkeys use its host name). Set `ORIGIN` yourself to choose it
- [ ] The volume that holds the database is kept: the app makes `JWT_SECRET_KEY`, `ADMIN_AUTH_KEY` and `SECRETS_KEY` on first boot and keeps them in `secrets.json` beside `app.db`. To set them yourself, use random values of 32 characters or more (`openssl rand -base64 32`)
- [ ] Node: a persistent volume at `/data` (the production default is `file:/data/app.db`; `DATA_DIR` moves it) or `DATABASE_URL` pointing at one, and one replica
- [ ] `CORS_ALLOWED_ORIGINS` set if the API is called from another origin
- [ ] `SENTRY_DSN` (optional)
- [ ] `pnpm build` and `pnpm test` pass

→ Next: [Deploy on Node](./guides/deploy.md).
