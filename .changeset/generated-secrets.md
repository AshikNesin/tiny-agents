---
"tiny-agents": minor
---

Secrets made on first boot. When `JWT_SECRET_KEY`, `ADMIN_AUTH_KEY` or `SECRETS_KEY` is not set, the server makes a random value once and keeps it in `secrets.json` in the data folder (only `SECRETS_KEY` in development). A set value still wins, so existing deploys do not change. A new production deploy now needs only `ORIGIN`.
