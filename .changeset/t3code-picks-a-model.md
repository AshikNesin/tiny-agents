---
"@tiny-agents/t3code": patch
---

A T3 Code task starts even when its T3 Code project has no default model. With no model picked for the task, the worker uses the project's default if it has one, else the model the token's T3 Code session runs on, else the first model of the first ready provider in T3 Code's own list (`bestModelOf` in `packages/t3code/src/index.ts`). Only when no provider is ready does the task fail, saying to turn one on or pick a model.
