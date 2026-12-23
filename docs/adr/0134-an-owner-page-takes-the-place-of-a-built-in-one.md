# ADR 0134: An owner page takes the place of a built-in one

- Status: **accepted** (builds on [0125](0125-the-owner-can-add-plugins-at-run-time.md) and [0131](0131-a-plugin-a-bot-writes-runs-at-once.md))
- Date: 2026-12-23

## Context

An owner plugin could add pages and links but not change what was there.
If the owner wanted a different home screen or a different chat list, the
only way was to edit the app and redeploy.

## Decision

**The address decides.** A page an owner plugin gives at an address the app
already serves is shown there in place of the built-in page. `OwnerPages` in
`apps/web/src/client/App.tsx` sits around every page of the shell and asks
the owner's plugins first.

**A link follows the same rule.** A link an owner plugin gives to an address
that already has a link in the same sidebar group replaces it.

**Settings cannot be replaced.** A page half that names an address under
`/settings`, `/login`, `/setup` or `/connect` is refused whole when it loads
(`checkOwnerWebPlugin`, [ADR 0129](0129-an-owner-plugin-cannot-take-the-app-down.md)).
Settings is where a plugin is switched off, so a broken or unwanted
replacement can always be undone.

**Switching the plugin off undoes it.** Nothing built in is removed or
edited; the built-in page is still there underneath.

## Alternatives that lost

- **Let a plugin patch a built-in component.** That makes every component's
  insides an interface, and two plugins patching one component collide.
  Replacing a whole page at its address is coarse but has no such knots.
- **Turn the shipped plugins into run-time plugins**, so each can be swapped
  out. They share types, tests and a build with the core; moving them out is
  a large change that buys nothing a replaced page does not.
- **A switch per built-in plugin.** It hides a feature but puts nothing in
  its place, and the server half would need the same switch.

## Consequences

- A replacement page starts from nothing. It gets no part of the page it
  replaces, and reaches data only through its own server half.
- A page given for `/chats` replaces the list, not a single chat at
  `/chats/<bot>`. A plugin names each address it takes.
- If two owner plugins give a page for one address, the one that loads first
  wins.
- A shipped plugin's server half, its tools and its routes, cannot be
  replaced. A bot's built-in tools are switched off per bot in its tool
  permissions, as before.
