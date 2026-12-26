# @tiny-agents/computer-sdk

## 0.2.2

### Patch Changes

- [#988](https://github.com/AshikNesin/tiny-agents/pull/988) [`d8efcd1`](https://github.com/AshikNesin/tiny-agents/commit/d8efcd1852b3ff6f8745ed2fb04d2aa55db7715a) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Tidying with nothing new on screen. A plugin now keeps the code only it uses
  in its own folder (ADR 0143), and the browser and computer session files sit
  with the live-view routes. If you wrote your own plugin and it imports
  `~/shared/task-protocol`, `~/shared/task-report`, `~/shared/brief`,
  `~/shared/handoff-link`, `~/shared/routines-schedule`,
  `~/shared/machines/routine` or a `~/server/api/bots/browser…` or
  `computer.sessions` path, it must import the new path or it will not load.
- Updated dependencies [[`6ea5dee`](https://github.com/AshikNesin/tiny-agents/commit/6ea5dee567cf7893ca24c97c753744f82d4ab451)]:
  - @tiny-agents/sandbox-sdk@0.3.1

## 0.2.1

### Patch Changes

- Updated dependencies [[`a6f5c22`](https://github.com/AshikNesin/tiny-agents/commit/a6f5c22857bcdad22efea88c6a27be93fa3daf4d)]:
  - @tiny-agents/sandbox-sdk@0.3.0

## 0.2.0

### Minor Changes

- [#780](https://github.com/AshikNesin/tiny-agents/pull/780) [`86f2814`](https://github.com/AshikNesin/tiny-agents/commit/86f2814e575763ae6dafb1c1048486beb3f8d4e8) Thanks [@AshikNesin](https://github.com/AshikNesin)! - The computer is driven by what is on screen, not by pictures of it (ADR 0082). The fifteen single-action `computer_*` tools are replaced by two: `computer_ax` reads the desktop's accessibility tree as text, with a ref per element, and runs a batch of clicks, fills, keys and window actions in one call, answering with only the lines that changed; `computer_gui` is the screenshot fallback, and its clicks carry the id of the frame their coordinates came from, so nothing is clicked once a window has moved. `computer_fill_secret` and `computer_request_takeover` are unchanged. Reading never asks for approval; closing a window, a closing shortcut and reading the clipboard always ask (`packages/agent/src/toolkits/computer.ts`). An owner who takes over stops a batch that is still running.
  
  A small helper script on the VM does the work (`packages/computer-sdk/src/helper-script.ts`); the desktop stack is now `COMPUTER_STACK_VERSION` v2, so a VM installs the accessibility packages listed in `COMPUTER_PACKAGES` (`packages/computer-sdk/src/vm-setup.ts`) on its next start, and the prebuilt sandbox image must be rebuilt. `@tiny-agents/computer-sdk` gains `computer.ax.observe`, `computer.ax.act`, `computer.capture` and `computer.gui`.
  
  Screenshots small enough for a many-image request are no longer dropped three at a time: a request keeps them until the ceiling in `packages/agent/src/context-trim.ts`, then retires a batch at once, so a desktop run stops rewriting the cached prompt.
  
  The desktop's Chrome now publishes its toolbar and page text, so a page open on the desktop reads as text too. A part of the screen with nothing to read (an icon grid, a canvas) is listed as `pixels only` with the region to zoom into. `computer_ax act` with `recipe: true` returns a confirmed batch aimed by name, ready to run again or to keep with `save_skill`. Fixed: an app started from the desktop tools was given relative config folders, with which Chromium did not open.

### Patch Changes

- Updated dependencies [[`ad5f8a7`](https://github.com/AshikNesin/tiny-agents/commit/ad5f8a7fd8e9db66b1df9d56a964343f20b2a721), [`5acfd96`](https://github.com/AshikNesin/tiny-agents/commit/5acfd963a59cefb2e239a7fddb711a213ef8fafc), [`abb77e4`](https://github.com/AshikNesin/tiny-agents/commit/abb77e46a9b6e7a1685f4f7d7097ab97c548aeec)]:
  - @tiny-agents/sandbox-sdk@0.2.0
