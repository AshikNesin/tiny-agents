---
"tiny-agents": patch
---

Bots get `browser_run` (`packages/agent/src/toolkits/browser-run.ts`): one call runs a short Playwright-style script (`page.getByRole(...).click()`, `fill`, `selectOption`, `innerText`, `waitFor`, `goto`) in a QuickJS sandbox from `@earendil-works/pi-codemode`, instead of one model turn per click. Every page call goes through the bot's guarded browser session (`BrowserSession.locate` in `packages/browser-sdk/src/locate.ts`), so the navigation guard, egress proxy, agent cue and owner takeover still apply. It returns the script's value and what changed on the page, or on failure the reason and the page calls made so far. Issue #744.
