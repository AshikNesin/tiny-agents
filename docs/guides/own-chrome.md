# Let a bot use your own Chrome

A bot can work in your own Chrome, with the logins you already have. It gets
its own tab group and never sees your other tabs.

## Set it up

1. In tiny-agents, open Settings → My Chrome. Download the extension and unzip
   it somewhere it can stay.
2. Open `chrome://extensions`, turn on Developer mode, choose Load unpacked and
   pick the folder.
3. Back in Settings → My Chrome, click Connect a Chrome and copy the link. Paste
   it into the extension.
4. Open a bot's settings and set Where it browses to My Chrome.

Your server must use https, unless it runs on the same computer. To update the
extension, download it again, replace the folder and press Reload in
`chrome://extensions`.

## While a bot works

- Chrome shows a bar that says tiny-agents is debugging the browser. Cancel on
  that bar stops every bot.
- The extension's panel lists the bots at work, with Show tab for each. When a
  bot needs you, the icon shows `!`. Do what it asks in its tab, then press Hand
  back.
- Sites you list under Sites bots can't open are blocked in the bots' tabs only.
- Turn off Let bots use this Chrome to stop every bot and close their tabs.

If Chrome is closed or the switch is off, the bot says so. It never moves to
another browser by itself. With two Chromes connected, bots use the one that
connected last.

A bot you share with guests can't use your Chrome, since they would act with
your logins. The limits and what they don't cover are in
[ADR 0120](../adr/0120-a-bot-may-use-the-owners-own-chrome.md).
