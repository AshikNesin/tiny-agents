---
"tiny-agents": minor
---

`compose.sandbox.yaml` runs the sandbox next to the app: `docker compose -f compose.yaml -f compose.sandbox.yaml up -d`. The app writes its public SSH key to `SANDBOX_PUBLIC_KEY_FILE` at boot and the sandbox container trusts it, so there is no host or key to set. Each change under `docker/sandbox` publishes `ghcr.io/ashiknesin/tiny-agents-sandbox` for amd64 and arm64.
