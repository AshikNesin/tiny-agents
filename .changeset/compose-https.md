---
"tiny-agents": patch
---

`compose.yaml` has an `https` profile: `DOMAIN=your.host docker compose --profile https up -d` adds Caddy, which gets a certificate and serves the app on ports 80 and 443.
