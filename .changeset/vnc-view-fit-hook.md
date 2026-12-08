---
"tiny-agents": patch
---

`VncView`'s loop that fits the remote browser window to its host is now the `useFitToHost` hook in `apps/web/src/client/lib/use-fit-to-host.ts`. It debounces host resizes, never overlaps an in-flight resize, re-sends the size that changed while one was in flight, and retries a failed resize. It returns the `fit` that `VncView` calls once the view is live, and is tested on its own.
