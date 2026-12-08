---
"tiny-agents": patch
---

The Instabox and exe.dev HTTP clients in the sandbox SDK share one JSON call, `fetchJson` in `packages/sandbox-sdk/src/http-json.ts`: it sends the request with a timeout, turns a timeout into "<service> did not answer <what> within <n> seconds.", hands a refused answer's status and body to the provider's own error, and reads the answer through its schema. Each provider keeps its own error wording, and every message reads as before.
