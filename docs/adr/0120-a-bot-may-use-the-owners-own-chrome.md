# ADR 0120: A bot may use the owner's own Chrome

- Status: **accepted**
- Date: 2026-12-22

## Context

Every bot browses in a browser the server runs. Some sites refuse a
server's address, and signing a bot in to each site is work the owner has
already done once, in their own Chrome.

The existing browser places apply to the whole server. Lending the
owner's Chrome that way would hand every bot the owner's logins.

## Decision

- **A Chrome extension relays the DevTools protocol.** It drives tabs with
  `chrome.debugger` and injects no scripts, so clicks and keys are real
  input and the SDK's own code runs unchanged
  (`packages/browser-sdk/src/extension/`).
- **The owner chooses it bot by bot.** A plugin offers such a place through
  the `botBrowserPlace` socket (`apps/web/src/server/plugins.ts`), separate
  from `browserPlace`, so it can never be picked for the whole server. A
  bot shared with guests can't have it, because guests would act with the
  owner's logins.
- **It fails instead of falling back.** When Chrome is not connected the
  bot is told so. It is never moved to another browser silently.
- **The extension holds the limits.** It allows a list of protocol methods
  and refuses the rest, the cookie store included
  (`packages/chrome-extension/extension/cdp-rules.js`). A bot drives only
  the tabs it opened. Sites the owner blocks are blocked by Chrome itself
  in those tabs. A compromised server meets the same limits.
- **Pairing gives a key that opens one thing.** A link works once, for a few
  minutes. It becomes a device key, stored only as a hash, which opens the
  extension's socket and nothing else. Removing the Chrome in Settings
  closes its socket at once.
  [ADR 0121](0121-logins-are-copied-one-way-into-the-shared-browser.md) also
  lets it write login copies.

## Consequences

- The laptop must be on. A routine that runs at night needs the server's
  browser.
- Chrome shows its "started debugging this browser" bar while a bot works.
  Cancel on that bar stops every bot.
- The pinning proxy of
  [ADR 0038](0038-browser-traffic-goes-through-a-pinning-proxy.md) runs on
  the server, so it does not cover this browser. The SDK still refuses a
  page at a private address, but not a name that changes its address after
  the check, nor every request a page makes.
- A new tab's first request can leave before the guard is attached. The tab
  is then closed if its address is private or blocked.
- The computer keeps the bot's server browser profile, since it can't reach
  the owner's Chrome.

## Alternatives considered

- **A remote debugging port.** Chrome ignores it on the default profile, and
  an open port gives any local program the whole browser.
- **Content scripts instead of the protocol.** They send synthetic events
  that sites can tell from real ones, and need a second driver beside
  Playwright.
- **A peer-to-peer link to the laptop.** The extension already reaches the
  server over a WebSocket, so it would add a dependency and solve nothing.
