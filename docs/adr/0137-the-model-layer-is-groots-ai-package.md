# ADR 0137: The model layer is groot's AI package

- Status: **accepted** (supersedes the model half of [0047](0047-sandbox-and-models-are-their-own-packages.md), amends [0028](0028-code-carries-no-comments.md))
- Date: 2026-12-23

## Context

ADR 0047 gave this app a models package of its own. Other groot apps then
needed the same thing: provider accounts, discovery, test calls, gateways that
serve Claude and GPT side by side. groot took that package as the base of
`@groot/ai` ([groot's ADR 0006](0006-one-ai-provider-layer.md)), so two copies
of one layer existed, and a fix to either had to be made twice.

## Decision

- **`@groot/ai` (`packages/ai`) replaces the models package.** It arrives by
  groot sync, like `packages/core`. There is no wrapper and no re-export:
  callers import `@groot/ai`, and `@tiny-agents/agent` no longer passes the
  model names on.
- **A change to the model layer is made in groot and synced.** The copy here
  is never edited, so a sync never has to merge it.
- **What is this app's own is passed in**, from
  `packages/agent/src/model-roles.ts`: the roles and their fallbacks
  (`MODEL_ROLES`), and the app name and the `plugin` provider kind
  (`MODEL_PROVIDERS`).
- **`packages/ai` and `tests/server/ai` may carry comments.** They are listed
  in `OUT_OF_SCOPE` in `scripts/lint/comments.mjs`. groot documents its
  packages in comments, and stripping them would make every sync a conflict in
  every file. The rule still covers all code written here, `packages/core`,
  `jobs`, `shell` and `ui` included, since those already differ from groot.
- **The import rules stay.** Lint R11 refuses pi-durable and
  `@tiny-agents/agent` in `packages/ai`, and R24 and R28 cover it as they
  covered the package it replaces.

## Consequences

- Saved accounts, models and roles are read as they were: groot kept the row
  shapes, and no migration runs.
- The `tiny-ai-gateway` provider kind comes with the package. "Detect
  automatically" stores such a gateway under that kind, so its Claude models
  are called on the Messages API. An account saved earlier keeps its kind.
- pi-ai's version is set by `@groot/ai`. The server bundle loads the copy the
  root `package.json` lists, and pi-durable must run the same one, so the
  three move together.
- An urgent model fix takes two merges, one in groot and one here.

## Alternatives considered

- **Keep the models package and copy fixes across.** That is what made the
  PDF fix reach one app of three.
- **Strip the comments on each sync.** The copy would differ from groot in
  nearly every file, and the three-way merge would conflict on each change.
