---
"tiny-agents": patch
"@tiny-agents/agent": patch
---

While the owner holds the browser (they took over in the live view, or `browser_handoff` asked them to), every `browser_run` step that would click, type, navigate, switch or close a tab, or send raw CDP is refused at once with a result saying the owner holds it; reading the page still works. Before, only a script's first such step checked, and it waited inside the 60-second script, so a takeover mid-script was ignored and a step could run late after hand-back. `browser_run` also notes when another chat drove the same tab in the last five minutes (`SHARED_TAB_MS` in `packages/agent/src/toolkits/browser-page.ts`).
