# The browser SDK

`@tiny-agents/browser-sdk` (`packages/browser-sdk`) drives a browser from any
project, wherever the browser runs. Every way in returns the same `Browser`
(`packages/browser-sdk/src/browser.ts`). Its root imports no sandbox code, so
a project that only wants a browser needs no sandbox. The design is in issue
#734 and ADR 0073.

## Open a browser

```ts
import { connectBrowser, openLocalBrowser } from "@tiny-agents/browser-sdk";
import { openSandboxBrowser } from "@tiny-agents/browser-sdk/sandbox";

const local = await openLocalBrowser({ executablePath: "/usr/bin/chromium" });
const remote = await connectBrowser({ cdpUrl: "ws://chrome.internal:9222/devtools/browser/…" });
const onBox = await openSandboxBrowser(box, { profile: "research", width: 1280, height: 800 });
```

- `openLocalBrowser` starts headless Chromium on this machine. Without a
  `profileDir` it uses a temporary one and removes it on `close()`.
- `connectBrowser` attaches to any CDP endpoint. `cdpUrl` may be a function,
  for a service that hands out a fresh URL per session. `headers` go with the
  connection, `liveUrl` is the service's own page to watch the browser, and
  `onClose` runs once after `close()`, for example to release the service's
  session. The SDK names no browser service: code that calls a service's API
  belongs to the caller.
- `openSandboxBrowser(box)` (from `/sandbox`) installs and starts Chrome on a
  `@tiny-agents/sandbox-sdk` box and gives a VNC live view.
  `close({ wipe: true })` also deletes the profile on the box. This subpath
  is the only part that needs `@tiny-agents/sandbox-sdk`, an optional peer
  dependency.

- `connectExtension(link)` (from `/extension`) drives a person's own Chrome.
  Chrome gives an outside program no debugging port on the profile people use,
  so the extension in `packages/chrome-extension` attaches `chrome.debugger`
  to its own tabs and carries the DevTools messages over the caller's socket.
  `open({ id, label })` gives each bot its own tabs, in a tab group named
  `label`, and `close()` closes them. The bot never sees the person's tabs.
  What it may send is decided on the person's computer, in
  `packages/chrome-extension/extension/cdp-rules.js`.

## Drive it

```ts
await browser.goto("https://example.com"); // { url, status, title }; a 404 is a result
const tree = await browser.snapshot(); // accessibility tree with refs like e12
await browser.click("e12");
await browser.type("e31", "tiny agents");
await browser.press("Enter");
await browser.screenshot({ labels: true });
await browser.tabs.list();
await browser.close();
```

Private and local addresses are refused unless their host is listed in
`allowedPrivateHosts`. `fillSecret` types `SecretValue`s into fields only on
the origin they belong to. `browser.live` is `{ kind: "vnc", view }` on a
sandbox, `{ kind: "url", url() }` when `connectBrowser` was given a
`liveUrl`, and otherwise `undefined`. Show a `vnc` view with
`@tiny-agents/live-view` (see `docs/guides/live-view.md`).

## In the app

The app keeps its pool of browsers per conversation, idle close and owner
takeover in `createBrowserSessions` (`packages/sandbox/src/browser-sessions.ts`).
Where the browser runs is a browser place, offered by a plugin: `local`,
`cdp` and `sandbox` (`apps/web/src/server/api/*-browser/`). Choose it in
Settings → Browser, which also shows the chosen place's own fields
(the `cdp` place asks for its URL and an optional token), or set
`BROWSER_PROVIDER`. On Automatic, `chooseBrowserPlace`
(`packages/sandbox/src/browser-place.ts`) takes the first place, in plugin
order, that claims the server, and otherwise `local`: a set
`BROWSER_EXECUTABLE_PATH` claims `local`, a CDP URL claims `cdp`, and a
sandbox claims `sandbox`. A place declares its fields in `options`, and the
core stores them like any setting (`apps/web/src/server/api/options/place-settings.ts`),
sealing a `secret` one.

A place that suits one bot and never the whole server, such as the owner's own
Chrome (`apps/web/src/core-plugins/own-chrome/`), is given to the
`BotBrowserPlaces` slot (`apps/web/src/server/api/bots/browser-place.ts`)
instead. The owner picks it in that bot's settings, and the
bot gets a profile of its own there (`placedBrowserProfile` in
`apps/web/src/server/api/bots/browser.targets.ts`).

A plugin that must set a browser up before any bot uses it, such as the one that
copies logins, offers `prepareBrowser`. It gets the profile name and the open
session.

A pool hands its place's `BrowserTransport` a profile name, never a path,
because only the transport knows which machine Chrome runs on. `local`
(`createChromiumTransport({ profilesDir })`) keeps profiles under the server's
data dir, `sandbox` (`createRemoteCdpTransport`) under
`SANDBOX_BROWSER_PROFILES_DIR` on the VM, which the Computer's Chrome shares
through the place's `sandboxProfilesDir`, and `cdp` leaves them to the
service. A name that is not a profile name (`browserProfileName`) is refused.
