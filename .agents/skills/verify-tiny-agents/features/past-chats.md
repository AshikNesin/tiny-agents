# Past chats

When a new chat starts (through `POST /api/v1/bots/<id>/reset`, or by going back to an earlier message; neither the web nor Android has New chat), the chat left behind becomes a past chat, named after its first message (or a model-written title) with its date range and message count. The command palette finds it by its title or last message. A past chat opens read-only; the user can go back to the current chat, continue the past chat (the chat they were on becomes a past chat in turn), or delete it after confirming.

## Sub-features

- `past-search` `⌘K`/`Ctrl+K`, type words from a past chat's title or last message: options under the `Past chats` group show the title and `<bot> · <date range>`. With no past chats the group is absent.
- `past-title` without a title model (faux) the title is the first owner message.
- `past-read` the read-only view (`/chats/<botId>/history/<chatId>`): heading `<bot> / <title>`, transcript, footer `data-testid=past-chat-footer` (`Past chat · <title>`) instead of the composer; `Back to current chat`.
- `past-continue` `Continue this chat` (footer button or `Past chat actions` menu): toast `Chat continued…`, the live chat is the old conversation, and it keeps going.
- `past-delete` `Past chat actions` → `Delete chat` → dialog `Delete this chat?` → `Delete`: toast `Chat deleted`, back to the current chat, gone from the palette.

## How to get to it (user POV)

- The command palette (`⌘K`/`Ctrl+K`, or the sidebar's Search button): type words, pick under `Past chats`. Guests do not get this group.

## Driving it with ta-verify

Preconditions:

- Baseline run, doctor OK, signed in. A bot of the journey's own (`setup:` via the API).

- **Empty.** `Ctrl+K`, type `plan the trip <stamp>`: no option under `Past chats`.
- **List.** Send `plan the trip <stamp>`, wait for the echo, `POST /api/v1/bots/<id>/reset`, reload. `Ctrl+K`, type `Echo: plan the trip <stamp>` (the last message): one option with the title and the bot's name; `GET /api/v1/bots/<id>/chats` has `title` = the message, `messageCount` 2.
- **Read.** Pick the option: URL has `/history/`, heading contains the title, footer reads `Past chat · <title>`, no composer. `Back to current chat` returns.
- **Continue (footer).** Find it again, footer `Continue this chat`: toast `Chat continued…`, not on `/history/`, the old echo shows, a new message gets its echo. The chats list is empty (the fresh chat was empty, so nothing new was recorded).
- **Search + actions menu.** Two more resets with a message between them; `Ctrl+K`, type `<stamp>`: two options under `Past chats`. Open the newest, `Past chat actions` → `Continue this chat`.
- **Delete.** Find the remaining past chat by its last message, `Past chat actions` → `Delete chat`; the confirm names the title and bot; `Delete`. Toast `Chat deleted`, list empty in the API, the palette finds nothing for `<stamp>` under `Past chats`.
- **Proof.** `ta-verify drive $S/journeys/past-chats.mjs` → `past-chats/history-list`, `continued`, `delete-confirm`, `deleted`.

## Gotchas

- An empty chat is never recorded: a reset on a fresh conversation, or continuing from one, adds no row.
- Faux mode makes no title side-call, so titles stay the first owner message; a real deployment may rename the chat a moment after the reset.
- Wait for each reply to finish (`Send message` visible again) before the reset, or the message count differs.
- The palette loads past chats when it opens; the options appear a moment after.
- The palette also lists the bot itself under `Bots` when the stamp matches its name: scope option lookups to the `Past chats` group.
