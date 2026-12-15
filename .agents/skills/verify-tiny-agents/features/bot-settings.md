# Bot settings

A user manages a bot from its chat header or its sidebar row. The `Edit <bot>` dialog is one form: name, description and Instructions, the autonomy dial (`Works on its own`), what it can reach (connections and skills) and sharing. A name another bot already has is refused under the Name field. The sidebar row's actions menu pins and unpins the bot, and opens the same editor. Deleting the bot (from the dialog or the row's menu) removes it from the sidebar at once with an Undo toast; the server deletes it when the toast goes, or at once if the page closes.

## Sub-features

- `bot-edit-open` the header's bot name `<bot> menu` → `Bot settings` opens dialog `Edit <bot>`, one form with no tabs: regions `What it can reach` and `Sharing`.
- `bot-edit-taken-name` saving a name another bot has keeps the dialog open, marks `Name` `aria-invalid=true` and shows the error under it; nothing is saved.
- `bot-edit-profile` `Name`, `Description`, `Instructions`, `Save changes`: toast `Bot updated`; header, composer placeholder and sidebar row follow the new name; the description shows atop the bot menu and in the empty chat.
- `bot-edit-persist` the saved values come back in the dialog after a reload and in `GET /api/v1/bots/<id>`.
- `bot-pin` row menu `Pin`: the bot moves above every unpinned bot (`pinnedAt` set; the list has no `Pinned` heading); `Unpin` moves it back.
- `bot-row-edit` row menu `Edit bot` opens the same dialog.
- `bot-delete` `Delete bot`: dialog closes, the row is gone, toast `Deleted <bot>` with `Undo`, the URL leaves the bot; about six seconds later the API no longer lists it.

## How to get to it (user POV)

- In a bot's chat: the bot's name in the header (`<bot> menu`) → `Bot settings`.
- Sidebar region `Bots`: hover the bot's row → `<bot> actions` → `Pin`/`Unpin`, `Edit bot`.

## Driving it with ta-verify

Preconditions:

- Baseline run, doctor OK, signed in. Two bots of the journey's own (`setup:` via the API): the one under test and one whose name is "taken".

- **Open.** `<bot> menu` → `Bot settings` in the header; dialog `Edit <bot>`, no tabs, `Name` holds the name.
- **Taken name.** Fill `Name` with the other bot's name, `Save changes`: `Name` gets `aria-invalid=true`, `A bot named "<other>" already exists` shows under it; the API still has the old name.
- **Save.** Fill `Name`, `Description`, `Instructions`; `Save changes`. Toast `Bot updated`; `<new name> menu`, placeholder `Message <new name>`, the sidebar row; the description appears once in the empty chat and atop the bot menu; `GET /api/v1/bots/<id>` matches.
- **Reload.** Reopen the dialog: all three fields hold the saved values. `Cancel`.
- **Pin/Unpin.** Of the two bots, take the one lower in the Bots region. Hover its row, `<bot> actions` → `Pin`: its row is now above the other's and `pinnedAt` is set. Again → `Unpin`: the order is back, `pinnedAt` null.
- **Edit from the row.** `<bot> actions` → `Edit bot`: the dialog shows the saved description.
- **Delete.** `Delete bot`, check the confirmation text, `Delete bot`. The row is gone, URL no longer has the id, not in `GET /api/v1/bots`.
- **Proof.** `ta-verify drive $S/journeys/bot-settings.mjs` → `bot-settings/edit-open`, `name-taken`, `saved`, `pinned`, `delete-undo`, `deleted`.

## Gotchas

- Bot names are unique; the 409 shows under `Name`, not as a toast.
- The row actions button is only visible on hover/focus: hover the row first.
- Skills and Sharing need skills and guest users set up and are not driven here; the autonomy dial is covered by `tests/e2e/bot-settings.spec.ts`.
- On a phone-width viewport `Delete bot` moves from the footer to just below `Instructions`.
