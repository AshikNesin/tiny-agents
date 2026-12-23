# Error screen

When a page or the whole app crashes, tiny-agents shows its own error screen with a way out. The owner can hand the crash to T3 Code with one click when it is connected (ADR 0130).

## Sub-features

- `crash-page` a crashed page keeps the sidebar and reads `Something went wrong`, with button `Reload`, link `Go home` and a closed `Technical details`.
- `crash-details` `Technical details` shows the error, page, route, browser, stacks and failed requests, with button `Copy details`. No query string or hash appears in it.
- `crash-send` with T3 Code connected, the owner has button `Fix in T3 Code` → `Sent to T3 Code. It is working on a fix.` with link `Open the thread`. The same crash again reads `T3 Code already has this error.`
- `crash-not-sent` when T3 Code does not answer, an alert starts `Nothing was sent.` and `Copy details` appears.
- `crash-not-connected` without T3 Code, and for a guest or a signed-out visitor, `Copy details` takes the button's place.
- `crash-full` when the app's code cannot load, the page reloads once and then shows the screen with no sidebar, reading `This page could not load`.
- `crash-plugin` a crash from an owner plugin names it and offers `Switch off plugin`. Covered by [Owner plugins](./owner-plugins.md).

## How to get to it (user POV)

- It replaces whatever crashed. There is no link to it.

## Driving it with ta-verify

Preconditions:

- Baseline run, doctor OK, signed in. The journey starts its own T3 Code stand-in on a free port and breaks the reply Storage reads.
- Run it with `up --prod` too: only a production build has the source maps that name the source files, and reloads once when a chunk is missing.

- **Journey.** `journeys/crash-screen.mjs`.

## Gotchas

- The journey clears the T3 Code URL when it ends. Never drive it against an instance with a real T3 Code.
- One drive per run: the crash it sends stays under way, so a second drive finds the first thread. Start a new run instead.
