---
"tiny-agents": minor
---

A computer SDK, `@tiny-agents/computer-sdk` (`packages/computer-sdk`), drives a Linux desktop on a sandbox from any project: `openComputer(box)` installs and starts the desktop, then takes screenshots, clicks, types, presses keys, lists and opens windows and apps, and reads and writes the clipboard. `desktop.actions([...])` runs several actions in one SSH round trip and says which one failed. The desktop's VM stack and X11 driver moved there from `packages/sandbox`, and the shared stack script is now `@tiny-agents/sandbox-sdk/stack`. The app's computer works as before. Design: issue #734.
