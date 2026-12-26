# @tiny-agents/browser-sdk

## 0.3.1

### Patch Changes

- [#1008](https://github.com/AshikNesin/tiny-agents/pull/1008) [`d5a192d`](https://github.com/AshikNesin/tiny-agents/commit/d5a192da49ef6060af54cffc1d6f4f823bd0b95d) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A bot's click on a link that should open a new tab now waits two seconds for the tab, not five, when no tab ever comes.

- [#986](https://github.com/AshikNesin/tiny-agents/pull/986) [`e88a73f`](https://github.com/AshikNesin/tiny-agents/commit/e88a73fbec27ce6a5f65227bcaf8c7f6539a3fa4) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A bot's click on a link that opens a new tab now waits for that tab, and a tab that opens late at a private address is closed. Before, a tab that took longer than half a second to appear was not checked. The browser guard also stops waiting on a tab as soon as it closes, and the T3 Code client no longer builds its fetch while the app is still loading.

- [#993](https://github.com/AshikNesin/tiny-agents/pull/993) [`175b358`](https://github.com/AshikNesin/tiny-agents/commit/175b358f7d161b7c1c25a86c8a71ecb95cce3a88) Thanks [@AshikNesin](https://github.com/AshikNesin)! - When a bot in your own Chrome clicks a link to a site you blocked, the click now ends as soon as the extension has closed the new tab. Before, the bot waited five seconds for a tab that was already gone. Reload the extension to get this.

- [#988](https://github.com/AshikNesin/tiny-agents/pull/988) [`d8efcd1`](https://github.com/AshikNesin/tiny-agents/commit/d8efcd1852b3ff6f8745ed2fb04d2aa55db7715a) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Tidying with nothing new on screen. A plugin now keeps the code only it uses
  in its own folder (ADR 0143), and the browser and computer session files sit
  with the live-view routes. If you wrote your own plugin and it imports
  `~/shared/task-protocol`, `~/shared/task-report`, `~/shared/brief`,
  `~/shared/handoff-link`, `~/shared/routines-schedule`,
  `~/shared/machines/routine` or a `~/server/api/bots/browser…` or
  `computer.sessions` path, it must import the new path or it will not load.
- Updated dependencies [[`6ea5dee`](https://github.com/AshikNesin/tiny-agents/commit/6ea5dee567cf7893ca24c97c753744f82d4ab451)]:
  - @tiny-agents/sandbox-sdk@0.3.1

## 0.3.0

### Minor Changes

- [#918](https://github.com/AshikNesin/tiny-agents/pull/918) [`acbea65`](https://github.com/AshikNesin/tiny-agents/commit/acbea65db8c9c1994e39e000b06ff256004e96c6) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A bot can browse in your own Chrome, with your logins. Pair it in Settings → Browser, then choose it as a bot's browser (`docs/guides/own-chrome.md`). Plugins can offer a browser to one bot at a time through the new `botBrowserPlace` socket.

- [#918](https://github.com/AshikNesin/tiny-agents/pull/918) [`acbea65`](https://github.com/AshikNesin/tiny-agents/commit/acbea65db8c9c1994e39e000b06ff256004e96c6) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Copy a site's login from your Chrome to the bots' shared browser, so they stay signed in while your computer sleeps (`docs/guides/own-chrome.md`). Plugins can prepare a browser before a bot uses it through the new `prepareBrowser` socket. Reload the extension after updating it: it asks for one more permission.

- [#918](https://github.com/AshikNesin/tiny-agents/pull/918) [`acbea65`](https://github.com/AshikNesin/tiny-agents/commit/acbea65db8c9c1994e39e000b06ff256004e96c6) Thanks [@AshikNesin](https://github.com/AshikNesin)! - `@tiny-agents/browser-sdk/extension` drives a person's own Chrome through the new Chrome extension (`packages/chrome-extension`). A click that opens a new tab at a private address is now refused in every browser.

## 0.2.1

### Patch Changes

- Updated dependencies [[`a6f5c22`](https://github.com/AshikNesin/tiny-agents/commit/a6f5c22857bcdad22efea88c6a27be93fa3daf4d)]:
  - @tiny-agents/sandbox-sdk@0.3.0

## 0.2.0

### Minor Changes

- [#764](https://github.com/AshikNesin/tiny-agents/pull/764) [`353ef5c`](https://github.com/AshikNesin/tiny-agents/commit/353ef5c5339c944b4556a79ea2a4760ab723a543) Thanks [@usehoplite](https://github.com/apps/usehoplite)! - Collapse the browser toolkit to code-mode `browser_run`, human-in-the-loop `browser_handoff`, and origin-bound vault tools (`browser_fill_secret`, `browser_enter_code`, `browser_save_secret`, `request_credentials`), retiring the 11 single-action browser tools. Upgrade `browser_run` with `readText`, `scroll`, `waitFor`, tabs, inline screenshots, guarded raw `cdp()`, and a per-chat scratch `store`; add `interactive` and topmost-modal snapshot scoping, OS-wide local browser discovery, stale lock cleanup, and blind browser-to-vault secret capture.

### Patch Changes

- [#774](https://github.com/AshikNesin/tiny-agents/pull/774) [`0ee7278`](https://github.com/AshikNesin/tiny-agents/commit/0ee727872f229a280a04dfe8ecc67a2554010480) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The browser snapshot no longer shows what is typed into password fields. `snapshotOf` reads the password inputs of every frame and prints `[hidden password]` in place of a textbox value that matches one. Before, a password the owner typed or a page prefilled reached the model as plain text ([#775](https://github.com/AshikNesin/tiny-agents/issues/775)).
- Updated dependencies [[`ad5f8a7`](https://github.com/AshikNesin/tiny-agents/commit/ad5f8a7fd8e9db66b1df9d56a964343f20b2a721), [`5acfd96`](https://github.com/AshikNesin/tiny-agents/commit/5acfd963a59cefb2e239a7fddb711a213ef8fafc), [`abb77e4`](https://github.com/AshikNesin/tiny-agents/commit/abb77e46a9b6e7a1685f4f7d7097ab97c548aeec)]:
  - @tiny-agents/sandbox-sdk@0.2.0
