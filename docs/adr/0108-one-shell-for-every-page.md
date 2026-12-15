# ADR 0108: One header, one dialog frame, and Back closes what is open

- Status: **accepted**
- Date: 2026-12-15

## Context

A visual review found the shell drawn several ways. Eight pages built their
own `<header>`, so the "N need you" pill showed on some phone pages and not
others, Home had an empty 48px band on desktop, and back arrows came in two
styles. Dialog footers came in four layouts. Dialogs faded in with a Motion
animation that stayed at opacity 0 when driven by Playwright (headless and
headed Chromium, and installed Chrome) and ignored reduced motion. Browser
Back with a dialog, the palette or the phone drawer open changed the page
under it and left the overlay up. A failed request looked like an empty list
on Scheduled, Storage and Models, and the chat said "No model is set up"
when the models request had failed.

## Decision

- **One page header.** `PageHeader`
  (`packages/shell/src/components/layout/PageHeader.tsx`) is the only
  `<header>` (lint R33). It always starts with the shell's `navButton`, which
  `AppShell` sets to the menu button with the "N need you" pill, and takes
  `title`, `back`, `actions` and `phoneOnly` (a page with `back` shows Back in place of the menu button) (Home and Chats: no band on a
  wide screen unless the sidebar is collapsed). `AppShell` keeps the count, so
  every page has it. Header actions are ghost buttons and at most one filled
  primary; no outline buttons.
- **Dialogs fade with CSS.** `DialogContent` and `AlertDialogContent` use
  Base UI's `data-starting-style` / `data-ending-style` with a 150ms
  transition and `motion-reduce:transition-none`. A dialog is visible the
  moment it mounts in every browser. `DialogFooter` owns the layout and takes
  no `className`: stacked full width with the primary on top on a phone, a
  right-aligned row with Cancel left of the primary from `sm` up, and a
  `start` slot for a secondary action or a note (Delete, Test connection).
- **Back closes the overlay.** `useBackToClose`
  (`packages/ui/src/use-back-to-close.ts`) pushes one same-URL history entry
  when an overlay opens; Back pops it and closes the overlay, and closing from
  the UI pops it. A navigation while that entry is current replaces it, so
  Back from the new page returns to the page the overlay was opened on.
  `Dialog` uses it (`closeOnBack={false}` opts out), as do the command menu
  and the phone drawer. Alert dialogs do not, so a leave-guard confirm never
  fights the router's blocker. It is the artifact panel's `PUSHED` pattern
  without a router.
- **A failed load says so.** `ErrorState` takes `onRetry`; Scheduled, Storage
  and Models show it instead of their empty state. The chat banner reads
  `modelStatus` (`store/bots.ts`): it says it couldn't check the models when
  the request failed and stays quiet while they are being checked.
- **Loading draws the shell.** The auth check and lazy pages draw
  `ShellSkeleton` / `PageSkeleton` (a transcript skeleton on chat and task
  routes) instead of a full-screen spinner. One spelling: "Loading…".
- **Tokens.** `--ring` is solid (≥3:1 on light and dark); `ring-ring/NN`,
  arbitrary `text-[NNpx]` and "Loading..." are refused by
  `scripts/check-design-tokens.ts`. Body sizes are named: `text-3xs`,
  `text-2xs`, `text-xs`, `text-ui` (13px), `text-sm`, `text-md` (15px).
- **A setting that takes effect at once is a Switch.** Notification toggles
  save when flipped; the Save button is for the fields.

## Consequences

- A new page gets the menu button and the pill by using `PageHeader`; it
  cannot forget them.
- A page or dialog test can assert on a dialog as soon as it opens; no opacity
  override is needed in screenshots.
- Pressing Back on a phone with the drawer or a dialog open does what a phone
  user expects.
