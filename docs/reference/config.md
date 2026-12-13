# Configuration (`config.ts`)

Application settings are a typed object in code, not a file. `defaultConfig(env)`
in `packages/core/src/config.ts` derives sensible values from the validated
environment; the app overrides what it wants in `apps/web/src/server/config.ts`
with `defineConfig()`; the entry passes those overrides to `bootstrap()`,
which merges the two before the first request.

```ts
import { config } from "@groot/core/config";

config.app.name; // "Groot"
config.jobs.pollIntervalSeconds; // 5
```

## Overriding

```ts
// apps/web/src/server/config.ts
import { defineConfig } from "@groot/core/config";

export const appConfig = defineConfig({
  app: { name: "Groot" },
  jobs: { batchSize: 25 },
});

// Or branch on the validated env:
export const appConfig = defineConfig((env) => ({
  rateLimits: { auth: { windowMs: 60_000, max: env.NODE_ENV === "production" ? 10 : 1000 } },
}));
```

Overrides deep-merge over the defaults (objects merge, arrays and scalars
replace, `undefined` is ignored). `defineConfig` is an identity helper that
gives you type checking and completion for `DeepPartial<AppConfig>`.

## Settings

| Path                            | Default                                                                           | Source                                         |
| ------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------- |
| `app.name`                      | `"Groot"`                                                                         | app override                                   |
| `app.port`                      | `3000`                                                                            | `PORT`                                         |
| `cors.origins`                  | `[]` (reflect the requesting origin)                                              | `CORS_ALLOWED_ORIGINS` (comma-separated)       |
| `trustedProxies`                | loopback and private networks (`PRIVATE_NETWORKS`)                                | `TRUSTED_PROXIES` (comma-separated, or `none`) |
| `auth.jwtExpiresIn`             | `"30d"`                                                                           |                                                |
| `auth.passwordIterations`       | `600_000` — PBKDF2 iterations (Node has no cap)                                   |                                                |
| `jobs.enabled`                  | `true` (`false` when `NODE_ENV=test`)                                             |                                                |
| `jobs.pollIntervalSeconds`      | `5` — Node poller interval                                                        |                                                |
| `jobs.batchSize`                | `10` — max jobs claimed per tick                                                  |                                                |
| `jobs.retryLimit`               | `3`                                                                               |                                                |
| `jobs.retryDelaySeconds`        | `60` — base delay, doubles per attempt (max 24 h)                                 |                                                |
| `jobs.activeTimeoutSeconds`     | `300` — an `active` job older than this times out                                 |                                                |
| `jobs.keepCompletedDays`        | `7` — completed/cancelled jobs + logs deleted after                               |                                                |
| `jobs.runInline`                | `true` — a job queued due runs a tick right away                                  |                                                |
| `logging.level`                 | `debug` dev / `info` prod / `silent` test                                         | `LOG_LEVEL`                                    |
| `passkey.rpName`                | `"Groot"` (tiny-agents: `"Tiny Agents"`)                                          | `RP_NAME`                                      |
| `passkey.rpId`                  | the host name of `ORIGIN`                                                         | `RP_ID`                                        |
| `passkey.origin`                | `"http://localhost:3000"`                                                         | `ORIGIN`                                       |
| `rateLimits.auth`               | 20 requests / 15 min per IP                                                       | tiny-agents: `AUTH_RATE_LIMIT_MAX` (max only)  |
| `rateLimits.admin`              | 10 requests / 15 min per IP (user management)                                     |                                                |
| `rateLimits.storage`            | 100 requests / 15 min per IP                                                      |                                                |
| `rateLimits.upload`             | 50 requests / 15 min per IP                                                       |                                                |
| `rateLimits.adminKey`           | 10 failed keys / 15 min per IP                                                    |                                                |
| `rateLimits.oauth`              | 60 requests / 15 min per IP — the MCP OAuth endpoints                             |                                                |
| `mcp.path`                      | `"/mcp"` — the MCP endpoint; its URL on `ORIGIN` is the OAuth resource            |                                                |
| `mcp.legacyClients`             | `true` — also serve 2025-era MCP clients (stateless Streamable HTTP)              |                                                |
| `mcp.allowedOrigins`            | `[]` — browser origins allowed to call `/mcp` besides `ORIGIN` and `cors.origins` |                                                |
| `mcp.dynamicClientRegistration` | `true` — offer RFC 7591 `/oauth/register`                                         |                                                |
| `mcp.clientIdMetadataDocuments` | `true` — accept HTTPS-URL client ids (Client ID Metadata Documents)               |                                                |
| `mcp.accessTokenTtlSeconds`     | `3600`                                                                            |                                                |
| `mcp.refreshTokenTtlSeconds`    | 30 days — restarts on every refresh                                               |                                                |
| `sentry.dsn`                    | `""` — both entries start Sentry only when set                                    | `SENTRY_DSN`                                   |
| `sentry.release`                | unset                                                                             | `SENTRY_RELEASE`                               |

The rate limits count in the app's `RateLimitStore`, in memory on Node
(`memoryRateLimitStore()` in `entry.node.ts`). `TRUSTED_PROXIES`
in the [setup guide](../setup-guide.md) says which proxies may name the client
address they count by.

## Env vs config

- **`env`** (`packages/core/src/env.ts`) holds secrets and runtime facts:
  what differs between deployments and has no sensible default in code
  (`JWT_SECRET_KEY`, `ADMIN_AUTH_KEY`, `DATABASE_URL`, `SENTRY_DSN`, ...). It is
  validated once by `parseEnv()` at boot, and every key in `envSchema` is read
  through the validated `env` or surfaced through `defaultConfig()`, never from
  `process.env`. See [Setup guide](../setup-guide.md#environment-variables).
- **`config`** holds tunables with defaults: what the app does with those
  facts. `defaultConfig(env)` sets them, `defineConfig()` overrides them, and
  feature code reads `config.*`.
- Adding a variable means adding it to `envSchema` and `.env.example`, plus a
  field in `AppConfig` and `defaultConfig()` when it tunes behaviour. A new
  tunable with no deployment input goes into `AppConfig` + `defaultConfig()`
  only.

Both are live bindings replaced by `bootstrap()`, so read them inside functions,
not at module top level (module-level reads see the development defaults).

## Claude plan engine

The engine's switch and fallback are the Claude plan account in Settings →
Models, not env. These tune the worker
connection. See [Use your Claude subscription](../claude-subscription.md).

Each `CLAUDE_WORKER_*` variable and its default is read in
`packages/claude-worker/src/protocol.ts`.

The worker also refuses `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`,
`ANTHROPIC_BASE_URL`, and the Bedrock, Vertex, and Foundry switches.

## Boot order

```
entry.node.ts
  bootstrap({ env, config: appConfig, db, storage, reportError })
    loadEnv(source)          parse + validate, dev defaults outside production
    setConfig(overrides)     defaultConfig(env) ⊕ defineConfig(...)
    configureLogger()        level from config.logging.level, pretty outside production
    setDb(...)               the Drizzle handle (better-sqlite3)
    setStorageAdapter(...)   StorageAdapter (local or memory), if given
    setErrorReporter(...)    Sentry or anything else, if given
  registerJobHandlers()      apps/web/src/server/app.ts
  createWebApp({ clientAddress, rateLimitStore, readiness })   the Hono app; its own rate-limit counters
```

`bootstrap()` runs once per process (`entry.node.ts`, `scripts/seed.ts`) and
once per test file (`tests/server/setup.ts`). Only the entry registers job
handlers and builds the app; tests build it with `createTestApp()`.
