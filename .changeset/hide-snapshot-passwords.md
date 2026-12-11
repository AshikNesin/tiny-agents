---
"tiny-agents": patch
"@tiny-agents/browser-sdk": patch
---

The browser snapshot no longer shows what is typed into password fields. `snapshotOf` reads the password inputs of every frame and prints `[hidden password]` in place of a textbox value that matches one. Before, a password the owner typed or a page prefilled reached the model as plain text (#775).
