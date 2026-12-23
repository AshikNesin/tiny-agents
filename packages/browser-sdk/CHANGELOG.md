# @tiny-agents/browser-sdk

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
