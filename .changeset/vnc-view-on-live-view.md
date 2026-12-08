---
"tiny-agents": patch
---

The app's browser and computer viewers now run on `<LiveView>` from `@tiny-agents/live-view`, so the app and other projects share one viewer. `createLiveView`'s `url` may return `{ url, scale }`, and `remoteResize` can change without reconnecting. Client tests fake `@novnc/novnc` instead of the app's own wrapper, which is gone.
