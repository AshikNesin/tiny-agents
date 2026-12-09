---
"tiny-agents": minor
---

A bot can now look up what was said in its earlier chats. When you refer to something from before ("what port did we pick for staging?"), it calls the new `search_past_chats` tool and gets the matching message, the ones around it, the chat's title and the date. Until now a bot only knew the short list of facts on the Memory page and could not read an earlier chat at all.

Search follows the bot's memory switch, never returns another bot's chats, and stops finding a past chat as soon as you delete it. Messages are copied into a search index after each reply and when the server starts, so existing chats become searchable on the first start after the upgrade with nothing to run. ADR 0074 records why the bot searches on demand and why the fact list is still sent whole.
