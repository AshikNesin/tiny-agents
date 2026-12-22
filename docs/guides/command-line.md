# Drive a bot's browser from a terminal

`tiny-agents` is a command that signs in to your server and drives one bot's
browser. It is a client of the server's `/mcp` ([MCP](../features/mcp.md)), so
the bot's permissions, your approvals and the vault's rules apply as they do for
any connected assistant. It keeps no browser of its own.

## Set it up

It needs Node 20 or newer. Settings → Use from other apps → Command line shows
the install command for your server. Then:

```bash
tiny-agents login https://agents.example.com
```

Your browser opens to approve the sign-in. Afterwards, in Settings → Use from
other apps, choose a bot for tiny-agents CLI. To use your own Chrome, choose a
bot that browses in [My Chrome](own-chrome.md).

## Use it

```bash
tiny-agents browser open news.ycombinator.com
tiny-agents browser click "new"
tiny-agents browser type "Search" "sqlite" --enter
tiny-agents browser snapshot "comments"
tiny-agents browser shot page.jpg
tiny-agents browser run 'return page.url()'
```

`tiny-agents --help` lists every command. A target is a ref from a snapshot,
such as `e12`, or the control's name. `run` takes the same script as the
`browser_run` tool (`packages/agent/src/toolkits/browser-run.ts`).

If the bot asks before it uses the browser, the command waits until you approve
it in Settings → Use from other apps.

## In a script

Make an API key in Settings → Use from other apps, then set `TINY_AGENTS_URL` and
`TINY_AGENTS_KEY`. The key gets its own bot, like any connection.

The sign-in is kept in your config folder (`packages/cli/src/store.ts`), readable
only by you.
`tiny-agents logout` deletes it. To end its access, remove the connection in
Settings.

In this repository, `pnpm tiny-agents` runs the command from source.
