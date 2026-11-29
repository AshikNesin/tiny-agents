---
"tiny-agents": patch
---

A value an env file wraps in quotes is read as the value inside them for every setting. Before, a quoted `AGENT_DB_PATH` or `DATA_DIR` was used with its quotes, so the server stayed healthy but wrote `agent.db` to a directory named `"` instead of the data volume, and agent history was lost on the next redeploy.
