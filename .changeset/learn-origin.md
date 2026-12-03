---
"tiny-agents": minor
---

Production no longer needs `ORIGIN`: when it is unset, the app keeps the URL of the browser that makes the first account at `/setup` in `secrets.json`. A set `ORIGIN` still wins.
