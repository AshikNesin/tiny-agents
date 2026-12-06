---
"tiny-agents": patch
---

The Android app's API calls are checked against the server: `pnpm mobile:fixtures` also writes every API route the server serves to `mobile/android/app/src/test/resources/wire/endpoints.json`, and `ApiPathsTest.kt` sends each HTTP and SSE call in `TinyAgentsApi.kt` and `CodeApi.kt` (WebSockets are not checked) through a recording client and fails on a method and path the server does not serve. A Code thread's event stream is now a wire fixture too.
