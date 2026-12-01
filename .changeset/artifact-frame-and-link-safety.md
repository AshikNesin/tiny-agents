---
"tiny-agents": patch
---

Sealed the artifact preview frame and the links model-controlled text can produce. The frame shell now generates a nonce and renders only a render request from the app that echoes it, the page sends the artifact content exactly once per frame load, and the embedder sets the frame's required CSP so a page the artifact navigates to cannot run. Tool source links and markdown anchors go through one link classifier that follows only http(s), mailto and tel URLs, so a `javascript:` URL renders as text and a protocol-relative link stays external. Frame versions are keyed by a hash of the whole content, so two versions that share a 64-character prefix no longer show the stale one.
