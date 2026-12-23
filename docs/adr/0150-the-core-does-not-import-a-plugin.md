# ADR 0150: The core does not import a plugin

- Status: **accepted** (builds on [0060](0060-a-small-core-and-plugins.md), [0122](0122-a-plugin-gives-to-slots.md), [0124](0124-a-plugin-is-one-folder.md) and [0139](0139-a-feature-is-a-plugin-and-a-service-stays-in-the-core.md))
- Date: 2026-12-23

## Context

The owner's rule is that a feature is a plugin and needs no core-file edit.
Nothing checked it. ADR 0124 gave each plugin doors (`contract.ts`,
`server/public.ts`, `web/public.ts`) and `plugin-shape.test.ts` let any core
file import any door. On 2026-12-23, 31 core files named 15 plugins that way,
and an agent that copied one of them passed every check.

## Decision

**A core file does not import a plugin, by a door or any other path.** The
core is everything under `apps/web/src/` outside `core-plugins/`. Lint R38
refuses the import, type-only and lazy ones too. Only the two plugin lists
and the generated plugin hosts are exempt. What the core needs, it declares as
a slot and the plugin gives to it; routes and jobs go in the plugin's surface.

**The 31 files of that day are listed, each with the plugins it names, in
`scripts/lint/core-plugin-imports.ts`.** A listed file may import only the
plugins on its own line, so `app-root.ts` cannot take on a ninth plugin
because it already has eight. An entry whose import or file is gone fails too,
until it is deleted.

**`pnpm verify:static` runs the plugin shape and plugin host tests.** An agent
runs it before pushing, and both failures come from adding or moving a plugin
file.

## Alternatives that lost

- **List files without their plugins.** Shorter, but the files agents edit
  most are on the list, and each would stay open to every plugin.
- **Extend `plugin-shape.test.ts`.** It runs in the test suite, not at commit.
- **Move the 31 files to slots now.** Each needs its own slot design. The list
  stops the growth without waiting for them.

## Consequences

- Removing a plugin import from a core file includes deleting its name from
  the list.
- The lint cannot see the base branch, so it cannot refuse a new line in the
  list. Its message says not to add one, and a line added there shows in
  review as what it is.
- Plugins still import each other through doors. This decision is about the
  core.
