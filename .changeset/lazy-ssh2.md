---
"tiny-agents": patch
---

The server loads ssh2 only when it first opens an SSH connection or makes a key, so an idle server without a sandbox uses less memory.
