---
"tiny-agents": minor
---

Approvals and tool rows now say what a bot is about to do in plain words. Commands, scripts, browser code, computer control and API calls take a short `intent` line from the model, such as "Run the bot-avatar tests in the tiny-agents checkout". An approval card leads with it ("Engineer wants to run the bot-avatar tests…") over a muted line naming the tool and its target. The raw code sits behind Show script / Show command, highlighted. When a call has no intent (older calls, MCP tools), the card shows a drafted line at once ("Run a script that uses browser_run on nesin.io/orukey") and swaps in one written by the chat-title model within about 3 seconds, if a model is set up. Rows in chat and approvals on Home read the same way, and the Android app leads with the intent too.
