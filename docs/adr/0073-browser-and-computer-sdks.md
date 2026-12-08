# ADR 0073: Browser and computer use are SDKs

- Status: **accepted** (follows [0072](0072-provider-machines-live-in-the-sandbox-sdk.md))
- Date: 2026-12-08
- Issue: #734

## Context

The sandbox SDK (#733) let other projects drive a sandbox machine. Browser use
and computer use stayed inside the app: the browser driver and the desktop
were only reachable through the app's session managers, which pool per
conversation and know about owners. The browser could run only on this server
or on the sandbox, so a browser service that hands out a CDP URL could not be
used. The live viewer called the app's ticket API directly.

## Decision

- **Three packages.** `@tiny-agents/browser-sdk` drives a browser,
  `@tiny-agents/computer-sdk` drives a desktop on a sandbox box, and
  `@tiny-agents/live-view` shows either in a page and serves its stream. The
  owner chose separate packages over subpaths of the sandbox SDK. `live-view`
  is separate so a page never pulls in Playwright or SSH, and a script never
  pulls in noVNC.
- **A browser needs no sandbox.** The root of `browser-sdk` has
  `openLocalBrowser` and `connectBrowser({ cdpUrl })`, and imports no sandbox
  code. `openSandboxBrowser(box)` is in its `/sandbox` subpath, the only part
  that needs `@tiny-agents/sandbox-sdk`.
- **The SDK names no browser service.** `connectBrowser` takes a CDP URL (or a
  function that returns one), headers, a live-page URL and a close hook.
  Calling a service's API is the caller's job.
- **One browser or desktop per call.** Pools per conversation, idle close and
  owner takeover stay in `packages/sandbox` (`createBrowserSessions`,
  `createComputerSessions`), which now use the SDKs.
- **Shared pieces move down.** The VM stack script that both the sandbox
  browser and the desktop install is `@tiny-agents/sandbox-sdk/stack`, and the
  token-checked forwarding server is `createForwardingServer` in
  `@tiny-agents/sandbox-sdk/ssh`. `packages/sandbox` re-exports the names it
  had, so its callers did not change.
- **Where the browser runs is a plugin**, as ADR 0071 made the sandbox. A
  plugin offers a `BrowserPlace` (`packages/sandbox/src/browser-place.ts`) in
  its surface's `browserPlace`; `local`, `cdp` and `sandbox` are the first.
  `BROWSER_PROVIDER` picks one; unset, the first that claims the env is used,
  so existing setups behave as before.
- **Lint R11 keeps the SDKs reusable.** No SDK imports the app, pi-durable or
  another `@tiny-agents` package except `@tiny-agents/sandbox-sdk` where it
  needs a box; the `browser-sdk` root imports none; `live-view` page code
  imports no `node:` module.

## Consequences

- Other projects install one package per capability and need a sandbox only
  for the desktop and the sandbox browser.
- A target-moved error from the desktop still counts as the vault's
  `VaultTargetMovedError` across packages, through a shared
  `Symbol.for` brand, since the computer SDK cannot import the browser SDK.
- The browser place is chosen in Settings → Features → Browser, as the
  sandbox place is, or by `BROWSER_PROVIDER`. A place's fields are its
  `options`, stored by the core.
- Each SDK keeps its own small copy of the failure helpers (`survived`,
  `alreadyClosed`), the price of importing nothing from the others.

## Alternatives considered

- **Subpaths of `@tiny-agents/sandbox-sdk`.** One package, but a project that
  only wants a browser at a CDP URL would install SSH, and the owner preferred
  separate packages.
- **A provider subpath per browser service in the SDK**, as ADR 0072 did for
  sandbox machines. A browser service's API differs from one to the next more
  than a machine's does, and a CDP URL is all the browser needs.
