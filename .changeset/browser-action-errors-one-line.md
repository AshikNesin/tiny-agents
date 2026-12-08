---
"tiny-agents": patch
---

A failed browser click or type now tells the bot why in one line, from `describeActionFailure` in `packages/browser-sdk/src/failures.ts`: the overlay that covers the target, a disabled, hidden or read-only control, or a ref that is no longer on the page. Each message ends with "Nothing was done." Before, the bot got Playwright's coloured call log (1,000+ characters), and a stale ref waited 15 seconds; now a stale ref fails at once.
