# Models

Models are owner data (issue #179): provider accounts, their models and the
model roles live in the database. Verify runs boot with `TINY_AGENTS_FAUX=1`,
which seeds a `Faux` account with one model, `Test Model (faux)`.

## Sub-features

- `models-settings`: Settings → Models (`/settings/models`): the `Faux` card; Add models → OpenAI Chat on a private local endpoint (no key) → `Add a single model` by id → `Add` behind step-up → a `Local test` card with the model; the account's `Disable` (status `Disabled`, the model unavailable in the catalog) and `Enable`; `Default models` table.

- `models-catalog`: `GET /api/v1/models` returns `models` (each with `providerName`, `available`, `unavailableReason`), `defaultModelId`, `canAnswer` and `providers` (`id`, `name`, `kind`, `status`, `enabled`, `modelCount`).
- `models-configured`: no `No model is set up` banner, sending enabled, the faux model replies `Echo: …`.

## How to get to it (user POV)

- Settings → Models (`/settings/models`). A bot runs on the `New bots` default model; the bot dialog and the composer have no model picker (ADR 0098).

## Driving it with ta-verify

- **Catalog.** `GET /api/v1/models`: `canAnswer: true`, `defaultModelId: "test-model"`, one `Faux` provider.
- **Configured.** No banner; send `model <stamp>` → `Echo: model <stamp>`.
- **Settings.** Plain `ta-verify up`. Adding the account asks for the step-up password once. `ta-verify drive $S/journeys/models.mjs` → `models-tab`, `models-single-filled`, `models-account-added`, `models-account-card`, `models-account-toggled`. A single model is added by id without listing the endpoint, so nothing is fetched (the endpoint, `http://127.0.0.1:9/v1`, need not answer); the catalog lists the model and its default stays `test-model`. `Check models` and `Connect` list the endpoint, so they need a reachable provider (see below).

## Against a real gateway

`ta-verify drive $S/journeys/models-gateway.mjs` with `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_GATEWAY_ID` and `CLOUDFLARE_API_KEY` in the shell that drives (never the server's env; without them it reports unreachable). It adds one gateway account with the custom provider `custom-zai-coding-plan` (`api/coding/paas/v4`), keeps Claude Sonnet 5.5, the custom GLM 5.3 models and Jev, Tests Sonnet and GLM-5.3-Flash, sets New bots and Auto-review, and chats with a bot on Sonnet 5.5 (`pong`) and then GLM-5.3-Flash (`ping`). Proofs: `gateway-checked`, `gateway-tested`, `gateway-defaults`, `gateway-sonnet-reply`, `gateway-glm-reply`. Real model calls, a few tokens each.

`ta-verify drive $S/journeys/models-gateway-custom.mjs` (same env) covers **Add a model** and a custom provider's model added by id before the provider is set up: it connects the gateway with Claude Haiku 5.5 only, picks Claude Opus 5.5 from Add a model's suggestions (search `claude-opus-5-5`), adds `custom-zai-coding-plan/glm-5.3` by id (`Add “custom-zai-coding-plan/glm-5.3” by id`; row: `custom-zai-coding-plan isn't set up…`; Test: `…answered 404 Not Found: the gateway reached it on the wrong path…`), opens `Custom providers` (slug prefilled), sets the base path `api/coding/paas/v4`, and Tests GLM-5.3 green. Proofs: `add-model-suggestions`, `glm-404-explained`, `glm-custom-prefilled`, `glm-answers`.

## Gotchas

- Real providers (Anthropic, OpenAI, the gateway) need network and keys: unreachable here. Offline, only Add a single model is drivable end to end; `Check models` → `Connect` is proven by the gateway journeys below.
- The faux account always answers, so the "No model is set up" banner needs a boot without `TINY_AGENTS_FAUX` and with no accounts.
