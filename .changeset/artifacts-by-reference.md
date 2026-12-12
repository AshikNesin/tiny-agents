---
"@tiny-agents/agent": minor
"tiny-agents": minor
---

`artifact_write` takes `from` instead of `content`: a sandbox path, `attachment:ID` or `artifact:ID@version`, read by the server so the model never retypes a file that already exists, and `artifact_read({id, to})` copies an artifact into the sandbox (`packages/agent/src/toolkits/artifacts.ts`, ADR 0083). Sources that are not UTF-8 text are refused for now.
