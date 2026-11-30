---
"tiny-agents": patch
---

Guests of a shared bot can no longer reach the owner's data through that bot's tools. Routine tools now work only on the calling bot's own routines and refuse in shared and unattended chats (a routine run's list included); task tools refuse outside the owner's own turns; and code_start, code_send and code_status refuse from a shared chat, while send and status only reach a thread the calling bot handed off or adopted in the owner's own chat. Before, a guest granted one shared bot could list, rewrite, delete or force-run any bot's routines, read and steer the owner's coding threads, and read the owner's whole task list.
