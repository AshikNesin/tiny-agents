# Owner plugins

A plugin the owner adds as a folder in the server's data directory. Nothing in it runs until the owner approves its exact files in Settings; an approved server half answers at `/api/v1/p/<id>/*`, and an approved page half brings links and pages after a reload (ADR 0125).

## Sub-features

- `owner-plugins-list` Settings → `Plugins` (`/settings/plugins`): region `Your plugins` names the folder; each plugin shows its name, a status (`Waiting for you`, `Running`, `Changed, waiting for you`, `Failed to load`), which halves it has, and `Read its N files` with the source.
- `owner-plugins-approve` `Approve and run` (or `Approve the change`) → `Running`; `GET /api/v1/p/<id>/...` answers. Before approval it is 404.
- `owner-plugins-page` after a reload the page half's link and page are in the app.
- `owner-plugins-diff` a plugin changed after approval shows region `Changes since you approved it`: each file as `<path> · changed|new file|removed`, removed lines in `<del>` starting `-`, added lines in `<ins>` starting `+`; `Approve the change` runs the new version, and until then the approved one answers.
- `owner-plugins-bot` a bot writes or changes a plugin with `write_plugin` (scripted model: `/plugin <name> <message>` writes a `plugin.ts` that answers `{ message }`); the reply starts `Saved the plugin "<name>". Nothing in it runs yet.`
- `owner-plugins-tools` a running plugin's row reads `Gives your bots: <plugin>_<tool>, …`; a bot calls one (scripted model: `/use <tool> <json arguments>`), the chat shows an approval card, and `Approve` runs it (ADR 0127). The hello example gives `hello_greet`, which answers `Hello, <name>, from your own plugin. That is greeting number <n>.`, counting in its store (ADR 0128)
- `owner-plugins-broken` an approved page half that is broken leaves the app up: a link without an icon gets a default one, and a crashing page or settings card reads `The plugin "<name>" stopped working` with button `Switch off plugin`, which opens Settings → `Plugins` with it off (ADR 0129, 0130).
- `owner-plugins-off` `Switch off` → `Waiting for you`; the server half is 404 again.

## How to get to it (user POV)

- Sidebar link `Settings` → link `Plugins` in navigation `Settings sections`.

## Driving it with ta-verify

Preconditions:

- Baseline run, doctor OK, signed in. The journey copies `docs/examples/plugins/hello/` into the folder `GET /owner-plugins` names.

- **Journeys.** `journeys/owner-plugins.mjs` for a folder the owner copies in; `journeys/plugin-builder.mjs` for a bot writing and changing one (ADR 0126).
