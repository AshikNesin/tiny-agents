---
"tiny-agents": minor
---

Where the browser runs is now a plugin, a browser place: `local`, `cdp` and `sandbox`. `BROWSER_PROVIDER` picks one; unset, a set `BROWSER_EXECUTABLE_PATH` picks `local`, a set `BROWSER_CDP_URL` picks `cdp` and a sandbox picks `sandbox`, as before. The new `cdp` place lets the bots use a browser at any CDP URL, with `BROWSER_CDP_TOKEN` sent as a bearer token. ADR 0073.
