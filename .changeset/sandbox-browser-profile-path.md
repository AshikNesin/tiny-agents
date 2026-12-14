---
"tiny-agents": patch
---

The sandbox browser starts again in Docker. It had been handed the server's `/data/browser-profiles` path and failed with "mkdir: cannot create directory '/data': Permission denied" on the VM. A `BrowserTransport` now takes a profile name and keeps the profile on its own machine: the server's data dir for `local`, the VM's `SANDBOX_BROWSER_PROFILES_DIR` for `sandbox`. The browser pool no longer creates or deletes profile folders on the server for a browser that runs elsewhere, and the Computer's Chrome shares a bot's browser profile only when the browser runs on the sandbox.
