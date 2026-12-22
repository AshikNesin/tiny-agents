---
"tiny-agents": patch
---

Fix ten races found by model checking the server with TLA-ts:

- Stopping sandbox work during its checks no longer pushes or opens a pull request, and a follow-up sent right after the stop is worked on.
- A stopped T3 Code hand-off stays stopped when a follow-up's run ends later.
- Self-heal keeps what you decided while the model was still judging, and never runs two checks at once.
- A routine paused or deleted while its check URL loads does not run, and runs that overlap that load are all counted.
- An idle browser finishes closing before its profile opens again.
- A bot that messages several bots at once is held to the same per-turn limit.
- A job cancelled while it waits behind another does not run.
