# Owner plugins

A plugin the owner adds as a folder in the server's data directory. Nothing in it runs until the owner approves its exact files in Settings; an approved server half answers at `/api/v1/p/<id>/*`, and an approved page half brings links and pages after a reload (ADR 0125).

## Sub-features

- `owner-plugins-list` Settings → `Plugins` (`/settings/plugins`): region `Your plugins` names the folder; each plugin shows its name, a status (`Waiting for you`, `Running`, `Changed, waiting for you`, `Failed to load`), which halves it has, and `Read its N files` with the source.
- `owner-plugins-approve` `Approve and run` (or `Approve the change`) → `Running`; `GET /api/v1/p/<id>/...` answers. Before approval it is 404.
- `owner-plugins-page` after a reload the page half's link and page are in the app.
- `owner-plugins-off` `Switch off` → `Waiting for you`; the server half is 404 again.

## How to get to it (user POV)

- Sidebar link `Settings` → link `Plugins` in navigation `Settings sections`.

## Driving it with ta-verify

Preconditions:

- Baseline run, doctor OK, signed in. The journey copies `docs/examples/plugins/hello/` into the folder `GET /owner-plugins` names.

- **Journey.** `journeys/owner-plugins.mjs`.
