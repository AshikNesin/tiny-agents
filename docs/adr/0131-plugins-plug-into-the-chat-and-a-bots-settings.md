# ADR 0131: Plugins plug into the chat and a bot's settings

- Status: **accepted** (builds on [0125](0125-the-owner-can-add-plugins-at-run-time.md))
- Date: 2026-12-23

## Context

A page half could add a sidebar link, a page and a settings section. The
place the owner spends their time, the chat, was closed to it: a plugin
could not add anything to the composer, to a message, or to a bot's
settings.

## Decision

**Four more slots**, each in `apps/web/src/client/lib/web-slots.ts`:

- `ComposerActions`: an item in the composer's plus menu.
- `MessageActions`: a button beside Copy on a message.
- `BotSections`: a section in a bot's settings.
- `ToolCards`: a card under a finished tool call (from ADR 0129, now open
  to owner plugins).

**A slot hands over plain values.** A composer action gets the bot's id,
the text and a `setText`. A message action gets the text. A plugin never
gets the composer's or the chat's own state objects, so those can change
without breaking a plugin.

**Each slot is read where it is drawn**, with `webGifts`, and follows the
live list of owner plugins (ADR 0129). The door,
`DOOR` in `owner-web-plugins.ts`, names what a run-time page half may
import.

## Alternatives that lost

- **Let a plugin render anything anywhere in the chat.** That makes the
  chat's markup an interface. Named places with small inputs are enough for
  the plugins asked for.
- **A toolbar of its own for plugins.** The composer already has a plus
  menu and a message already has an action row. A second row is clutter.
- **Give a message action the whole message.** The message type carries
  tool calls and internal ids. Text covers saving, sending and translating;
  more can be added to the input when a plugin needs it.

## Consequences

- A message action shows on every message, the owner's own included.
- A composer action cannot send; it changes the text and the owner sends.
- Two plugins that give the same label both show. Nothing orders them
  beyond the order plugins load in.
