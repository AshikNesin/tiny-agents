# ADR 0129: An owner plugin cannot take the app down

- Status: **accepted** (builds on [0125](0125-the-owner-can-add-plugins-at-run-time.md) and [0126](0126-a-bot-can-write-a-plugin-and-the-owner-reads-the-diff.md))
- Date: 2026-12-23

## Context

A run-time plugin's page half is bundled without a typecheck and joins the same
slots as the app's own pages. The browser checked only its `id`. A link without
an icon, or a page that threw, therefore crashed the whole signed-in app, and
with it Settings, the one place where the owner can switch the plugin off.

## Decision

- **The browser checks what a page half gives, when it loads it.**
  `checkOwnerWebPlugin` (`apps/web/src/client/lib/owner-web-plugin-check.ts`)
  refuses the whole page half for a bad label, path, page or card, and logs
  why. A missing or invalid icon is not worth losing a page over, so it becomes
  a default icon.
- **A plugin's page may not take the paths that recovery needs**, such as
  Settings and sign-in, and its settings section may not replace a core one.
- **Every component it gives is wrapped in an error boundary**
  (`apps/web/src/client/components/PluginBoundary.tsx`) before it reaches a
  slot, so each place that draws a slot is covered without knowing about
  plugins. A crash shows a message naming the plugin.
- **The app's routes have error elements**, one inside the shell that keeps the
  sidebar and one around everything.
- **Writing bundles the page half without running it**
  (`ownerPluginPageProblems`) and tells the bot about a missing import. It
  reads only the plugin's own files, so an error cannot quote another file.

## Alternatives that lost

- **Check only on the server.** It cannot see values without running code the
  owner has not approved, and it would not cover plugins already approved.
- **Refuse to load an approved plugin whose import is missing.** That would
  also stop its working server half and tools. The boundary contains it.
- **A switch that opens the app without plugins.** More to find and explain
  than an app that stays up.

## Consequences

- An approved plugin is covered as soon as the new app loads, with no new
  approval.
- A page half that blocks the browser, for example with an endless loop, is
  not contained. It runs in the app's own page.
