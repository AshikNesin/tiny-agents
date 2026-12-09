---
"tiny-agents": patch
---

browser_run failed on the deployed server: the build inlined pi-codemode, whose QuickJS wasm and worker resolve relative to its own file, and the prod image never installed quickjs-wasi. pi-codemode and quickjs-wasi are now root dependencies, so the bundle keeps pi-codemode external and the image installs both; the production smoke exercises browser_run against the built bundle.
