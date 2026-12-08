---
"tiny-agents": patch
---

`tests/server/mobile/wire-fixtures.test.ts` now also records the Android responses that had no fixture, among them the vault, PR reviews, a thread's pull request and the live view tickets; `PARSERS` in `WireFixturesTest.kt` lists every fixture with its parser. The Android parsers that required a field the server leaves out now read it as optional, and the ones that checked a key with `has`, `isNull` or `optJSONObject` now read it through the tracked `Json.kt` readers, so the shape check sees those keys.
