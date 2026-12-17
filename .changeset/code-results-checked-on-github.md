---
"tiny-agents": minor
"@tiny-agents/t3code": minor
---

A coding result from T3 Code is now checked against GitHub before it reaches you. Each pull request it names is read with `gh pr view` in your sandbox: its state, head commit and CI. A "done" with red CI, or a pull request it says it merged that is not merged, now asks you with a one-line reason. Pending CI or auto-merge is read again until it settles. When GitHub cannot be read, the card and the reply say "CI not checked" and why. The reply and the hand-off card show GitHub's facts first, then T3 Code's summary and the checks it reports, each labelled as its own words. The orchestrator's output schema (`ORCHESTRATOR_OUTPUT_SCHEMA` in `packages/t3code/src/index.ts`) drops each pull request's `state` for a `merged` claim and adds optional `checks`. The rules are `verifyReport` in `apps/web/src/server/api/t3code/handoffs.verify.ts`.
