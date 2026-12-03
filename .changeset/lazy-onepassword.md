---
"tiny-agents": patch
---

The server loads the 1Password SDK only when it first talks to 1Password, so an idle server without 1Password no longer starts its WASM core.
