---
"tiny-agents": patch
---

Adding or deleting an MCP connection or a model account no longer asks for your password. The password is asked only when a stored secret could go to a new host (changing a connection's or account's address, linking a vault item to a connection), and for vault reveal, copy, link and delete, and backup download.
