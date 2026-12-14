# Tool permissions

A bot's stored per-tool permission still applies, though the web no longer sets it (ADR 0098): Allow runs unattended, Ask waits for an approval card in the chat, Off hides the tool from the bot. An Ask call shows a card `<bot> wants to <action>` with Deny, Approve and Always allow; Always allow approves and switches that tool to Allow for the bot.

## Sub-features

- `perm-card` the approval card, `Nothing runs until you answer.`
- `perm-deny` Deny: the row reads `<Label> … denied by you`, the bot is told the owner denied the call.
- `perm-approve` Approve: the call runs once; the permission stays Ask.
- `perm-always` Always allow: the call runs and the tool becomes Allow (no card next time).
- `perm-off` Off: no card, the bot gets `Tool <name> is not available`.

## How to get to it (user POV)

- The card appears in the chat whenever the bot calls an Ask tool. Which tools ask is set by the autonomy dial and its action classes (ADR 0096), and by a permission stored on the bot before the per-tool controls were removed.

## Driving it with ta-verify

Preconditions:

- Baseline run, doctor OK, signed in. A faux bot (setup through the API is fine: the bot is not the feature).
- The faux trigger `/browse 1` makes the bot call `browser_snapshot` (`Read the page`, read-only, default Allow) once.
- The permission is set through the API: `PATCH /api/v1/bots/<id>` with `{ toolPermissions: { browser_snapshot: "ask" } }`.

- **Card + Deny.** Set `ask`, send `/browse 1 …` → text `<bot> wants to read the page`. `Deny` → button `Read the page denied by you …`, reply `Echo: The owner denied this browser_snapshot call…`.
- **Approve.** Send again, `Approve` → the tool runs (in a verify run it answers `No browser is installed on the server…`); permission still `ask`.
- **Always allow.** Send again, `Always allow` → permission becomes `allow`; the next `/browse 1` shows no card.
- **Off.** Set `off` through the API → `/browse 1` gets `Echo: [error] Tool browser_snapshot is not available`, no card.
- **Proof.** `ta-verify drive $S/journeys/tool-permissions.mjs` → `approval-card`, `denied`, `always-allowed`, `off`.

## Gotchas

- Approve and Deny buttons have no per-card scope in ARIA; keep one card waiting at a time and use `exact: true`.
- With no browser binary in a verify run, an approved `browser_snapshot` ends in an error row; that still proves the call ran.
