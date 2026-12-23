# Owner plugins

A plugin the owner adds as a folder in the server's data directory. A folder copied in runs only once the owner approves its exact files in Settings (one a bot writes runs at once, ADR 0131); an approved server half answers at `/api/v1/p/<id>/*`, and an approved page half brings links and pages after a reload (ADR 0125).

## Sub-features

- `owner-plugins-list` Settings → `Plugins` (`/settings/plugins`): region `Your plugins` names the folder; each plugin shows its name, a status (`Waiting for you`, `Running`, `Changed, waiting for you`, `Failed to load`), which halves it has, and `Read its N files` with the source.
- `owner-plugins-approve` `Approve and run` (or `Approve the change`) → `Running`; `GET /api/v1/p/<id>/...` answers. Before approval it is 404.
- `owner-plugins-page` within a few seconds of approval, with no reload, the page half's link and page are in the app; switching the plugin off removes them the same way.
- `owner-plugins-diff` a plugin changed after approval shows region `Changes since you approved it`: each file as `<path> · changed|new file|removed`, removed lines in `<del>` starting `-`, added lines in `<ins>` starting `+`; `Approve the change` runs the new version, and until then the approved one answers.
- `owner-plugins-bot` a bot writes or changes a plugin with `write_plugin` (scripted model: `/plugin <name> <message>` writes a `plugin.ts` that answers `{ message }`). The tool asks in the chat by default (`Approve`, `Always allow`); once allowed, the reply starts `The plugin "<name>" is saved and running.` and the plugin answers at once (ADR 0131).
- `owner-plugins-chat-card` under a finished `write_plugin` step the chat shows region `Plugin <name>`: the same row as Settings, with its status, `Switch off` and `Read its file`. A guest and a failed write get no card.
- `owner-plugins-hooks` a server half may export `on` (listeners for `message.received`, `turn.ended`, `tool.finished`) and `every` (`{ minutes, run }`); neither has a screen of its own, so check what the plugin wrote to its store through its own route (ADR 0132).
- `owner-plugins-chat-slots` the hello example adds `Write a greeting` to the composer's plus menu (`composer-add`), which puts `Hello from your own plugin.` in the composer. A plugin can also add a button beside `Copy message`, a section in a bot's settings and a card under a tool step (ADR 0133).
- `owner-plugins-replace` a page half that gives a page at a built-in address (for example `/tasks`) is shown there in place of the built-in page, and its link replaces the built-in link to that address; `/settings/*` is never replaced (ADR 0134).
- `owner-plugins-builtin` a folder named like a built-in plugin (for example `memory`) holds changed files laid over the shipped ones; once approved its page half is rebuilt and replaces the shipped one without a reload, Settings reads `Your changes to a built-in plugin`, and Switch off brings the shipped plugin back (ADR 0135). A changed server file (for example a route added to `server/memories.routes.ts`) answers without a restart and stops answering once switched off (ADR 0136). Journey: `plugin-builtin.mjs`.
- `owner-plugins-tools` a running plugin's row reads `Gives your bots: <plugin>_<tool>, …`; a bot calls one (scripted model: `/use <tool> <json arguments>`), the chat shows an approval card, and `Approve` runs it (ADR 0127). The hello example gives `hello_greet`, which answers `Hello, <name>, from your own plugin. That is greeting number <n>.`, counting in its store (ADR 0128)
- `owner-plugins-broken` an approved page half that is broken leaves the app up: a link without an icon gets a default one, and a crashing page or settings card reads `The plugin "<name>" stopped working` with button `Switch off plugin`, which opens Settings → `Plugins` with it off (ADR 0129, 0130).
- `owner-plugins-off` `Switch off` → `Waiting for you`; the server half is 404 again.
- `owner-plugins-delete` button `Delete <name>` in a plugin's row → dialog `Delete <name>?` → `Delete` removes the row, the folder, its approval and its store; `GET /api/v1/p/<id>/` is 404. A row that reads `Your changes to a built-in plugin` has no such button. A bot does the same with `delete_plugin` (scripted model: `/use delete_plugin {"name":"<name>"}`), which always asks (ADR 0138).

## How to get to it (user POV)

- Sidebar link `Settings` → link `Plugins` in navigation `Settings sections`.

## Driving it with ta-verify

Preconditions:

- Baseline run, doctor OK, signed in. The journey copies `docs/examples/plugins/hello/` into the folder `GET /owner-plugins` names.

- **Journeys.** `journeys/owner-plugins.mjs` for a folder the owner copies in; `journeys/plugin-builder.mjs` for a bot writing and changing one (ADR 0126).
