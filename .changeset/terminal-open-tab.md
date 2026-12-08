---
"tiny-agents": patch
---

Opening a terminal tab is one call: `openTab` in `terminal.open.ts` creates the tab and maps its errors, and both the terminal route and `terminalIn` (a review's or project's terminal) use it, so opening one from a review without tmux now names the install command as the Terminal page does. The terminal service in `terminal.instance.ts` reads the sandbox connection on each call (`createTerminalService` in `packages/sandbox/src/terminal/terminal.ts` now also takes a function for `connection`), so changing the sandbox setting no longer has to replace it and `resetTerminalService` is gone.
