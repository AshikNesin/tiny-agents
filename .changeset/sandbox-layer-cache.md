---
"tiny-agents": patch
---

Rebuilding the local Docker sandbox after an update is faster. The image now installs what changes least first and the Claude Code pins and entrypoint last, so a Claude Code bump or an entrypoint edit no longer reinstalls the desktop, Chrome and Node, and apt and npm downloads are kept in BuildKit caches between builds.
