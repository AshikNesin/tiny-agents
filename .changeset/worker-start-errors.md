---
"tiny-agents": patch
"@tiny-agents/code": patch
"@tiny-agents/amp": patch
---

Starting an Amp or T3 Code task no longer fails with an unexplained 500. When the worker refuses, the app now answers 502 with the worker's own reason. Amp's "Project not found" says that the Amp project setting must be the project as ampcode.com names it, which is not always the GitHub owner/repo.
