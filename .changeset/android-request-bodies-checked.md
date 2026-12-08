---
"tiny-agents": patch
---

The JSON bodies the Android app sends are checked against the server. `ApiPathsTest.kt` records each body its API calls send, with the route, in `mobile/android/app/src/test/resources/wire-requests.json` and fails when the app's bodies change until `WIRE_REQUESTS_UPDATE=1` rewrites it. `tests/server/mobile/request-bodies.test.ts` sends each body, and an array in its place, to its route: the route must refuse the array as a whole body, which shows it parses the body before anything else answers, and accept the app's body. A call whose body never reaches its route's schema must be listed in that test's `UNREACHED`.
