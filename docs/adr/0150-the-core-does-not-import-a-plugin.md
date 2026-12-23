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
core is everything under `apps/web/src/` outside `core-plugins/`. What the core
needs, it declares as a slot and the plugin gives to it; routes and jobs go in
the plugin's surface.

**Lint R38 refuses a path into `core-plugins/<id>` written in the code**, in
quotes or backticks, whether the import is static, type-only or lazy. A
backtick path counts when the plugin's name, or only the part before it, is
computed.

- Four files may import any plugin: the two plugin lists (`server/plugins.ts`,
  `client/plugins.ts`) and the two generated hosts (`server/plugin-host.gen.ts`,
  `client/plugin-host.gen.ts`). Any other `.gen.ts` file is checked like the
  rest.
- No core file, those four included, may `export ... from` a plugin: that
  would open the plugin to every core file.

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
- **The known remaining gap is a new line in the list.** The lint cannot see
  the base branch, so it accepts one. The rule's message says not to add one,
  and only review stops it. A check against the base branch would close this;
  this decision does not build it.
- These pass the lint too, and only review sees them:
  - a listed file, a plugin list or a generated host imports a plugin and
    passes the value on without `export ... from` (`import { x }`, then
    `export { x }`), so another core file reads the plugin through it;
  - a path joined with `+`, or split so that no one string or template holds
    `core-plugins/<id>`;
  - an `oxlint-disable` comment, which every lint rule here allows.
- Plugins still import each other through doors. This decision is about the
  core.
