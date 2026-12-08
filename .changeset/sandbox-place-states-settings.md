---
"tiny-agents": patch
---

A sandbox place that has its settings now states only its fields, how it reads them and how it builds its machine: `settingsPlace` in `packages/sandbox/src/place.ts` turns a settings error into a machine that names it on first use, derives the connection key from the settings, and answers `configured` from the same read. `configured` now receives the place's setting reader, so the Instabox and exe.dev places report not configured until their key or token is saved, and the MicroVM until its env vars are set. The exe.dev place checks VM names with the SDK's `EXEDEV_NAME` from `packages/sandbox-sdk/src/exedev/api.ts`.
