# Chat search

A bot can look up what was said in its earlier chats with the owner. When the owner refers to something from before, the bot searches those chats by keyword and gets back the matching message, the messages around it, the chat's title and the date. A deleted past chat is no longer found, and a bot with memory switched off cannot search.

## Sub-features

- `search-found` a message from a past chat comes back under that chat's title, with the reply that followed it.
- `search-current` matches in the chat the owner is in are titled `This chat`.
- `search-deleted` after `Delete chat` on a past chat, its messages no longer match.
- `search-off` with the bot's memory switch off, the search answers `Memory is off for this bot, so past chats cannot be searched.`

## How to get to it (user POV)

- In a bot's chat, ask about something said in an earlier chat. The reply's tool line reads `Searched past chats`.
- The switch is the bot's memory switch on the Memory page (`/memory`).

## Driving it with ta-verify

Preconditions:

- Baseline run, doctor OK, signed in. A bot of the journey's own (`setup:` via the API).

- **Say and leave.** Send `the staging port is 6543 heron<stamp>`, wait for the echo, then `POST /api/v1/bots/<id>/reset` (the web has no New chat; Android starts one this way), then reload.
- **Found.** Send `/recall heron<stamp>`: the reply starts `Echo: Found 1 match in earlier chats` and quotes `<past_chat title="<first message>" …>` with `owner: <first message> you: Echo: <first message>`.
- **Deleted.** Delete the past chat through the API, send `/recall 6543`: one match, titled `This chat`; no second block under the deleted chat's title.
- **Off.** `PATCH /bots/<id>` `{ memoryEnabled: false }`, send `/recall heron<stamp>`: the reply is the memory-off sentence.
- **Proof.** `ta-verify drive $S/journeys/chat-search.mjs` → `found`, `deleted`, `off`.

## Gotchas

- The faux model only searches on `/recall <keywords>`; a real model decides for itself when to search.
- A chat's messages become searchable when its turn ends, so the message that asks is never among its own results.
- Two matches next to each other come back as one block, so `/recall` of a word in both the message and its echo reports one match.
- After the first `/recall`, its echo quotes the fact, so later searches for the fact's words also match in `This chat`.
