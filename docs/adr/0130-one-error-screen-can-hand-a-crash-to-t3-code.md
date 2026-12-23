# ADR 0130: One error screen, which can hand a crash to T3 Code

- Status: **accepted** (builds on [0119](0119-self-heal.md) and [0129](0129-an-owner-plugin-cannot-take-the-app-down.md))
- Date: 2026-12-23

## Context

ADR 0129 contained crashes inside pages and plugins. A crash in a provider, or
app code that did not load, still left a blank page. A contained crash was also
only visible in the browser console, so the owner had to describe it by hand to
get it fixed.

## Decision

- **Every crash shows `CrashScreen`** (`apps/web/src/client/components/CrashScreen.tsx`),
  in the shell when only a page or plugin crashed, and full screen when more did.
  `startApp` (`apps/web/src/client/boot.tsx`) puts a boundary above every
  provider and also catches code that does not load. The screen brings its own
  query client and uses no router, store or plugin. If it crashes too, plain
  words and a link remain.
- **`Fix in T3 Code` goes through self-heal.** A crash becomes a self-heal
  problem and fix like any other (`reportCrash`), so the project, merge policy,
  retries and follow-up are the same, and one crash has one fix. The fingerprint
  uses the plugin, else the first source file of our own, else the route.
- **It works with self-heal's own checks switched off**, because the owner asked.
- **T3 Code is checked before anything is saved.** If it does not answer, the
  owner hears that nothing was sent. If it goes away after the check, the fix
  waits and the self-heal loop sends it.
- **The server decides what leaves.** `cleanReport`
  (`apps/web/src/shared/crash-report.ts`) runs in the browser for the copied
  text and again on the server. It drops query strings, hashes, everything in a
  stack that is not a frame, quoted text, secrets and names in vault paths. The
  route is owner-only and rate limited, and the brief marks the crash as data.
- **The build keeps client source maps for the server**
  (`scripts/lib/server-client-maps.ts`), without the source text and outside the
  served folder. The brief then names source files. A chunk with no map keeps
  its name, and the brief names the commit.

## Alternatives that lost

- **A direct call to T3 Code from the route.** It would need its own duplicate
  handling, retries and merge rule.
- **Sending every crash on its own.** Crashes come from any visitor's browser
  and are untrusted. The owner's click is the filter.
- **Asking what the owner was doing.** The stack, route and failed requests
  usually say it, and the owner can write in the thread.

## Consequences

- The link first opens the orchestrator's thread. It changes to the thread
  that does the work once T3 Code reports it.
- Redaction is by pattern. An error message that quotes one short private word
  can still carry it.
- An error in an event handler or a promise does not reach the screen. React
  has nothing to replace there, and the app shows its usual messages.
