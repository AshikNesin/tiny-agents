# ADR 0139: A feature is a plugin, and a service others depend on stays in the core

- Status: **accepted** (builds on [0135](0135-a-built-in-plugin-is-rebuilt-at-run-time.md))
- Date: 2026-12-23

## Context

The owner wants every feature to be a plugin a bot can change. Moving the
terminal was a plain move. Moving the whole vault was not: models,
connections, backups and step-up all import its services, and so do four other
plugins. The rule for plugins is that outside code reaches a plugin only
through its doors (`server/public.ts`, `web/public.ts`, `contract.ts`). A door
wide enough for all of those became one file that imports the whole vault,
which imports bots, which imports every plugin. Anything that needed one small
function then loaded the whole app, and tests that fake a Node module before
loading the app stopped working.

## Decision

**A feature becomes a plugin: its pages, its routes and its tools.** That is
the part an owner or a bot wants to change, and nothing else imports it.

**A service that other parts depend on stays in the core.** The vault's
secrets, step-up and backends stay in `apps/web/src/server/api/vault`, and its
page, forms and routes move to `core-plugins/vault`. Log export stays in the
core because the crash handler flushes it, and its settings card and routes
move to `core-plugins/observability`.

**A plugin can add a card to a Settings section the app already has**
(`SettingsCards`). Backup and log export were cards inside the Server section.
They keep that place without the Settings page importing them.

Moved in this decision: `terminal`, `vault` (pages and routes), `backup`,
`observability` (settings and routes).

## Alternatives that lost

- **Move the whole vault and widen its door.** Tried first. It made every
  importer of the door load the whole app.
- **Give backup and log export their own Settings sections.** No new slot, but
  two more entries in the Settings sidebar for two small cards.

## Consequences

- What stays in the core on purpose: bots and chat, models, people, options,
  uploads, notifications, live view, updates, and the vault's and log
  export's services. Each is used by many other parts.
- A sidebar link that a plugin of the owner's adds to the library now comes
  after Vault, because Vault's link is a plugin's link like any other.
- In the Server section, Backup and Log export now come first and Updates
  after them.
- Dictation was still core code when this was decided.
  [ADR 0140](0140-a-plugin-can-put-a-control-in-the-chat-composer.md) moved it.
