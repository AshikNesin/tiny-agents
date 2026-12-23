# ADR 0140: A plugin can put a control in the chat composer

- Status: **accepted** (completes [0139](0139-a-feature-is-a-plugin-and-a-service-stays-in-the-core.md))
- Date: 2026-12-23

## Context

Voice input was the last feature that fit the rule of ADR 0139 and was still
core code. Its button sits beside Send, writes into the text box as you speak,
and keeps the box read-only and Send off until it is done. The only composer
slot, `ComposerActions`, is a menu item that runs once. It cannot hold the box.

## Decision

**`ComposerControls` gives a component a place beside Send.** The composer
hands it four things: a ref to the text box, `setText`, whether the composer
is disabled, and `hold`.

**`hold(true)` makes the box read-only and turns Send off; `hold(false)` gives
them back.** The composer counts who holds, so two controls cannot release
each other, and a control that goes away releases its hold.

**Voice input is the `dictation` plugin.** Its routes, socket, button and
speech model loader move to `core-plugins/dictation`.

## Alternatives that lost

- **Hand the control the composer's whole state.** More power, but every
  change inside the composer would then break plugins.
- **Leave voice input in the core.** Nothing else imports it, so by ADR 0139
  it is a feature.

## Consequences

- A control from a plugin of the owner's is checked and contained like every
  other gift: if it throws, a short message takes its place.
- A control that holds the box and never lets go keeps Send off until the
  owner switches the plugin off or reloads.
