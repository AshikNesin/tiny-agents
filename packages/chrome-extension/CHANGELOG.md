# @tiny-agents/chrome-extension

## 0.2.1

### Patch Changes

- [#993](https://github.com/AshikNesin/tiny-agents/pull/993) [`175b358`](https://github.com/AshikNesin/tiny-agents/commit/175b358f7d161b7c1c25a86c8a71ecb95cce3a88) Thanks [@AshikNesin](https://github.com/AshikNesin)! - When a bot in your own Chrome clicks a link to a site you blocked, the click now ends as soon as the extension has closed the new tab. Before, the bot waited five seconds for a tab that was already gone. Reload the extension to get this.

## 0.2.0

### Minor Changes

- [#918](https://github.com/AshikNesin/tiny-agents/pull/918) [`acbea65`](https://github.com/AshikNesin/tiny-agents/commit/acbea65db8c9c1994e39e000b06ff256004e96c6) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A bot can browse in your own Chrome, with your logins. Pair it in Settings → Browser, then choose it as a bot's browser (`docs/guides/own-chrome.md`). Plugins can offer a browser to one bot at a time through the new `botBrowserPlace` socket.

- [#918](https://github.com/AshikNesin/tiny-agents/pull/918) [`acbea65`](https://github.com/AshikNesin/tiny-agents/commit/acbea65db8c9c1994e39e000b06ff256004e96c6) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Copy a site's login from your Chrome to the bots' shared browser, so they stay signed in while your computer sleeps (`docs/guides/own-chrome.md`). Plugins can prepare a browser before a bot uses it through the new `prepareBrowser` socket. Reload the extension after updating it: it asks for one more permission.

- [#918](https://github.com/AshikNesin/tiny-agents/pull/918) [`acbea65`](https://github.com/AshikNesin/tiny-agents/commit/acbea65db8c9c1994e39e000b06ff256004e96c6) Thanks [@AshikNesin](https://github.com/AshikNesin)! - `@tiny-agents/browser-sdk/extension` drives a person's own Chrome through the new Chrome extension (`packages/chrome-extension`). A click that opens a new tab at a private address is now refused in every browser.

### Patch Changes

- [#962](https://github.com/AshikNesin/tiny-agents/pull/962) [`8292630`](https://github.com/AshikNesin/tiny-agents/commit/8292630b6ccefb27cb5e1e7405eddb560ef5bcad) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Settings has one Browser section (`apps/web/src/client/components/BrowserSettings.tsx`). It holds the Browser switch and where the shared browser runs, which were in Features, plus the copied logins and My Chrome, which had a section of its own. Old `/settings/own-chrome` links, pairing links included, open the new section.
