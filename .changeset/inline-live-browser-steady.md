---
"tiny-agents": patch
---

The live browser card in a chat keeps one connection for as long as the bot keeps browsing. It used to close and reconnect each time you sent a message (web and Android), and on Android also each time the bot took another browser step, because the card was removed and put back. It now stays through the gap before a turn's first browser step (`browserUsedThisTurn` in `apps/web/src/client/lib/browser-panel.ts`, `liveBrowserCall` on Android), and Android holds the connection for a moment while the card moves. The glow the agent draws on the page it is using no longer pulses: the pulse repainted the whole page every frame, so a live view of a still page streamed about 28 Mbit/s and stuttered on a slower link.
