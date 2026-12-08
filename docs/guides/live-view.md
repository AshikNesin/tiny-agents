# The live-view SDK

`@tiny-agents/live-view` (`packages/live-view`) shows a live browser or
desktop in a page and serves it safely. It imports no other `@tiny-agents`
package, and its page code imports no `node:` module, so a page bundle never
pulls in Playwright or SSH. The design is in issue #734 and ADR 0073.

## In the page

```ts
import { createLiveView } from "@tiny-agents/live-view";

const view = createLiveView(element, {
  url: () => fetchTicketUrl(), // called again on every reconnect
  interactive: false,
  onState: (state) => console.log(state), // connecting, live, reconnecting, closed
});
view.setInteractive(true);
view.close();
```

With React:

```tsx
import { LiveView } from "@tiny-agents/live-view/react";

<LiveView url={ticketUrl} interactive={driving} onState={setState} />;
```

The viewer is noVNC. It reconnects after a drop, backing off up to 30 seconds.
`url` may also return `{ url, scale }` when each ticket carries the display's
scale. `remoteResize: true` asks the display to match the viewer's size, and
`setRemoteResize` (or the `remoteResize` prop) changes that without
reconnecting. The app's own viewer, `VncView`
(`apps/web/src/client/components/browser/VncView.tsx`), is built on `<LiveView>`.

## On the server

```ts
import { serveLiveView } from "@tiny-agents/live-view/server";

wss.on("connection", (ws) => serveLiveView(ws, computer.live.view, { input: "view-only" }));
```

`serveLiveView` pipes the VNC stream to the WebSocket. With `input:
"view-only"` it drops every key, pointer and clipboard event before it reaches
the display, so a viewer can watch but not act. The messages it lets through
are `FORWARD` in `packages/live-view/src/server/rfb-view-only.ts`. With
`input: "allowed"`, `onInput` runs on each input event, which the app uses to
hand control to the owner. Checking who may connect is the caller's job: the
app redeems a one-time ticket first (`apps/web/src/server/api/live/desktop.vnc.ts`).
