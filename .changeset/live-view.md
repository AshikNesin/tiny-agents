---
"tiny-agents": minor
---

A live-view SDK, `@tiny-agents/live-view` (`packages/live-view`), shows a live browser or desktop in any page and serves it safely. `createLiveView(element, { url })` connects a noVNC viewer that reconnects by itself, `@tiny-agents/live-view/react` wraps it as `<LiveView>`, and `@tiny-agents/live-view/server`'s `serveLiveView(ws, view, { input })` pipes a VNC stream to a WebSocket, dropping every key and pointer event when `input` is `"view-only"`. The app's viewer and VNC bridge now use it, and work as before. Design: issue #734.
