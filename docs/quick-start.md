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

`pnpm dev` creates `data/dev.db`, applies migrations, seeds a demo user,
then starts the Node server with Vite in middleware mode (HMR on
the same port). Nothing to configure: every environment variable has a
development default. Copy `.env.example` to `.env` only when you want to
override something.

The app is served at **`http://localhost:3000`**. If
[portless](./guides/portless-https.md) is installed globally, `pnpm dev` runs
through it instead and serves **`https://tiny-agents.localhost`**
(`https://tiny-agents.localhost:8888` when no portless proxy is already
running; first run asks to trust a local certificate). `PORTLESS=0 pnpm dev`
skips it even when it is installed.

Optional: `pnpm groot:setup` renames the app (package name, `app.name`,
`RP_NAME`) and offers to install portless.

## 2. Sign in

Email `demo@example.com`, password `demo@example.com` (from `scripts/seed.ts`).

To create another user, call the admin endpoint with the development admin key:

```bash
# https://tiny-agents.localhost under portless
curl -X POST http://localhost:3000/api/v1/auth/users \
  -H "Content-Type: application/json" \
  -H "X-Admin-Auth-Key: dev-only-admin-key" \
  -d '{"email":"you@example.com","password":"a-long-password"}'
```

More recipes in [API requests](./reference/api-requests.md).

## 3. Add a feature

A feature is a folder under `apps/web/src/server/api/<feature>/` with a Zod
schema, a service and a Hono router, plus a table in the app schema.

1. **Table** in `apps/web/src/server/db/schema.ts`:

   ```ts
   export const posts = sqliteTable("posts", {
     id: integer("id").primaryKey({ autoIncrement: true }),
     title: text("title").notNull(),
     ...timestamps,
   });
   ```

   Then `pnpm db:generate` and commit the new file in `apps/web/drizzle/`.

2. **Routes** in `post.routes.ts`:

   ```ts
   import { Hono } from "hono";
   import type { AppEnv } from "@groot/core/types";
   import { ok } from "@groot/core/utils/api-response.utils";
   import { parseBody, parseId } from "@groot/core/utils/controller.utils";
   import * as service from "./post.service";
   import { createPostSchema } from "./post.schema";

   const router = new Hono<AppEnv>();
   router.get("/", async (c) => ok(c, await service.findAll()));
   router.post("/", async (c) =>
     ok(c, await service.create(await parseBody(c, createPostSchema)), 201),
   );
   router.get("/:id", async (c) => ok(c, await service.findById(parseId(c.req.param("id")))));
   export default router;
   ```

3. **Mount** it in `apps/web/src/server/app.ts` next to the other protected routers:
   `api.route("/posts", postRoutes);`

The service and schema files, tests and background jobs are covered in
[Development workflow](./guides/development.md); the full pattern in
[Architecture](./guides/architecture.md).

## 4. Call it from the client

```ts
import { apiClient } from "@groot/shell/lib/api";

const posts = await apiClient.get<Post[]>("/posts");
const created = await apiClient.post<Post>("/posts", { title: "Hello" });
```

`apiClient` is a thin `fetch` client: it prefixes `/api/v1`, sends the session
cookie, unwraps `data` and throws an `ApiError` on failure. A 401 from the
session guard (code `SESSION_INVALID`) is reported to the session store, which
signs the user out. See [Client](./features/client.md).

## Commands

Every `pnpm` script is listed in
[Development workflow](./guides/development.md#commands).

## Production checklist

- [ ] `NODE_ENV=production`
- [ ] Make the first account from the public URL: the app keeps that URL as `ORIGIN` (passkeys use its host name). Set `ORIGIN` yourself to choose it
- [ ] The volume that holds the database is kept: the app makes `JWT_SECRET_KEY`, `ADMIN_AUTH_KEY` and `SECRETS_KEY` on first boot and keeps them in `secrets.json` beside `app.db`. To set them yourself, use random values of 32 characters or more (`openssl rand -base64 32`)
- [ ] Node: a persistent volume at `/data` (the production default is `file:/data/app.db`; `DATA_DIR` moves it) or `DATABASE_URL` pointing at one, and one replica
- [ ] `CORS_ALLOWED_ORIGINS` set if the API is called from another origin
- [ ] `SENTRY_DSN` (optional)
- [ ] `pnpm build` and `pnpm test` pass

→ Next: [Deploy on Node](./guides/deploy.md).
