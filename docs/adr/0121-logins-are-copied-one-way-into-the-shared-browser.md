# ADR 0121: Logins are copied one way, into the shared browser

- Status: **accepted**
- Date: 2026-12-22

## Context

A bot in the owner's own Chrome
([ADR 0120](0120-a-bot-may-use-the-owners-own-chrome.md)) stops when the laptop
sleeps. A routine at night needs the server's browser, signed in to the same
sites.

## Decision

- **The owner copies one site at a time.** The extension reads that site's
  cookies and the localStorage of its open tabs. Nothing else in the profile is
  copied: no IndexedDB, history or bookmarks.
- **Copies travel from the laptop to the server only.** With one writer there
  is nothing to merge and no conflict to settle. One Chrome owns each site's
  copy, and a new version replaces the whole site, because half a login is a
  broken one.
- **They go into the shared browser profile.** That profile already means "the
  owner's logins", and a bot's browser profile setting already decides who gets
  it. A second list of bots per site would be two answers to one question.
- **What the site renewed for the bot is kept.** A copy is written once. When
  the browser opens again, only what it lost comes back: session cookies, or
  everything if the site's data is gone. Otherwise a day-old copy would undo a
  session the site renewed overnight.
- **Plugins prepare a browser through a socket.** `prepareBrowser`
  (`apps/web/src/server/plugins.ts`) runs after a browser opens and before a bot
  uses it. If it fails, the browser still opens and the failure is logged.
- **Copies are sealed with `SECRETS_KEY`**, one per site, and
  `scripts/secrets-rotate.ts` re-seals them. Removing a site deletes its copy at
  once, and signs the shared browser out at once or when it next opens.
- **The device key now does two things.** It opens the extension's socket and
  writes copies. It can't read one back.

## Consequences

- Every bot on the shared browser gets the login, one shared with guests
  included, as with any login made there by hand. A bot can read the cookies of
  the browser it drives.
- The extension runs one small script in tabs of the copied sites, to read
  localStorage. Driving pages still injects nothing.
- A token renewed in localStorage without a page load or a cookie change is
  copied at the next one of those.
- Sites that tie a login to the device, or keep it in IndexedDB, still need My
  Chrome.
- Someone who takes the device key can write false logins for a site until the
  Chrome is removed.

## Alternatives considered

- **Two-way sync.** It needs versions, conflict storage and a way to restore,
  for logins a bot can make again by itself.
- **A peer-to-peer sync engine.** The server is already there and always on.
- **Copying the profile folder.** Chrome encrypts cookies with a key held by
  the operating system, so the files are useless elsewhere.
