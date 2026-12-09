---
"tiny-agents": patch
---

A bot's tool calls and thinking in chat are now one quiet line above the reply, built by `workLine` in `apps/web/src/client/lib/tool-call-text.ts`. While the bot works, the line names the running step and counts up from the turn's start. When it is done, it says what it used, such as "Used Browser (7 actions) 3.2s", or the one step it took, or "Thought". It opens to a compact list of steps, each of which still opens to its input and output. Approval, question and hand-off cards stay outside the line, in full view.
