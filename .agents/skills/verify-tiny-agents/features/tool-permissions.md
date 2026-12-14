# Tool permissions

A bot's stored per-tool permission still applies, though the web no longer sets it (ADR 0098): Allow runs unattended, Ask waits for an approval card in the chat, Off hides the tool from the bot. An Ask call shows a card `<bot> wants to <action>` with Deny, Approve and Always allow; Always allow approves and switches that tool to Allow for the bot.

## Sub-features

- `perm-card` the approval card (`Approve`, `Deny`, `Always allow`, `Allow for every bot`); nothing runs until you answer: the sidebar reads `<bot>, 1 awaiting approval` and no `Used the browser` step shows.
- `perm-deny` Deny: the tool row reads `… · 1 failed`, the bot is told the owner denied the call.
- `perm-approve` Approve: the call runs once; the permission stays Ask.
- `perm-always` Always allow: the call runs and the tool becomes Allow (no card next time).
- `perm-off` Off: no card, the bot gets `Unknown tool "<name>"`.

## How to get to it (user POV)

- The card appears in the chat whenever the bot calls an Ask tool. Which tools ask is set by the autonomy dial and its action classes (ADR 0096), and by a permission stored on the bot before the per-tool controls were removed.

## Driving it with ta-verify

Preconditions:

- Baseline run, doctor OK, signed in. A faux bot (setup through the API is fine: the bot is not the feature).
- The faux trigger `/browse 1` makes the bot call `browser_run` (through `call_tool`) once.
- The permission is set through the API: `PATCH /api/v1/bots/<id>` with `{ toolPermissions: { browser_run: "ask" } }`.

- **Card + Deny.** Set `ask`, send `/browse 1 …` → text `<bot> wants to use the browser`. `Deny` → button `Used the browser · 1 failed`, reply `Echo: The owner denied this browser_run call…`.
- **Approve.** Send again, `Approve` → the tool runs (in a verify run it answers `No browser is installed on the server…`); permission still `ask`.
- **Always allow.** Send again, `Always allow` → permission becomes `allow`; the next `/browse 1` shows no card.
- **Off.** Set `off` through the API → `/browse 1` gets `Echo: Unknown tool "browser_run"…`, no card.
- **Proof.** `ta-verify drive $S/journeys/tool-permissions.mjs` → `approval-card`, `denied`, `always-allowed`, `off`.

## Gotchas

- Approve and Deny buttons have no per-card scope in ARIA; keep one card waiting at a time and use `exact: true`.
- With no browser binary in a verify run, an approved `browser_run` ends in an error row; that still proves the call ran.
