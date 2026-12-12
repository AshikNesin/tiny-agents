---
"tiny-agents": minor
---

Android shows artifacts: a card on the tool row that saved one, an Artifacts library in the drawer, and a viewer that renders Markdown and code natively, images through the signed-in client, pages in a locked-down WebView and files as a download (`mobile/android/app/src/main/kotlin/groot/mobile/feature/artifacts/`). The raw route now serves `.html` and `.svg` versions as pages under the frame's sandboxing policy, which also gives the web panel an "Open in new tab" (ADR 0083).
