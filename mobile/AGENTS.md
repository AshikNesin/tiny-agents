# AGENTS.md

groot-mobile-app is a native Android (Kotlin + Compose) and iOS (Swift + SwiftUI) boilerplate.
Improvements land here and sync down to child apps; child fixes go back upstream as PRs.
The full design is in `docs/rfcs/0001-groot-mobile-app.md`.

## Where code goes

| You're changing | Put it in | Synced? |
|---|---|---|
| Screens, ViewModels, navigation, data, custom components | `android/app/`, `ios/App/` | Never — app-owned |
| Brand colors and spacing | `android/app/src/main/kotlin/groot/mobile/ui/brand/`, `ios/App/Sources/UI/Brand/` | Never |
| Theme, tokens, settings screen, build info, logging | `android/kit/`, `ios/GrootKit/` | Yes — read-only in children |
| Gradle conventions | `android/build-logic/` | Yes |
| Versions | `android/version.properties`, `ios/App/Config/Version.xcconfig` | Never |

In a child app, never edit kit files. Copy what you need into app code, or send the fix upstream with
`pnpm groot:upstream`. See `docs/guides/customizing-ui.md`.

## Rules and enforcers

| Rule | Enforcer |
|---|---|
| The kit never imports app code, ViewModels, navigation, networking or databases | `pnpm check:boundaries` |
| No hardcoded colors or dp values outside kit tokens and the app's `brand/` folder | `pnpm check:tokens` |
| Kit files stay unedited in children | `pnpm check:kit-edits` (warns) |
| Versions live in `android/version.properties`, never in build files | `pnpm check:boundaries` |
| Every path a doc mentions exists | `pnpm check:doc-refs` |
| Every change ships with a changeset (`pnpm changeset`; `--empty` for docs/CI-only) | `changeset status` in CI on PRs |
| Kit public API is explicit (`public`, return types) | Kotlin explicit API mode in `groot.android.library` |
| No new dependency without a size-budget note in the PR | `pnpm size:android`, `pnpm size:ios` (3 MB download budget each) + review |

## Commands

```bash
pnpm check            # everything CI runs; skips platforms this machine can't build, and says so
pnpm android:test     # JUnit + Robolectric + Compose UI tests
pnpm android:lint
pnpm size:android     # release AAB -> bundletool download size vs. budget
pnpm ios:test         # (macOS) kit + app unit tests on the simulator
pnpm ios:lint         # (macOS) SwiftLint
pnpm size:ios         # (macOS) iOS download size vs. budget
pnpm screenshots      # renders reference screens to android/app/build/outputs/roborazzi/
pnpm groot:check      # (child apps) what would sync from the boilerplate
```

Setup and prerequisites: `docs/quick-start.md`.

## Conventions

- Small files, one concept each. Screens are stateless composables; a `...Route` wrapper connects a ViewModel.
- Read colors from `MaterialTheme.colorScheme` / `GrootTheme.colors` and spacing from `S` (e.g. `S.lg`).
- Unit tests use fakes passed by constructor: no network, clock or real disk.
- Compose performance: Strong Skipping is on; don't add `@Stable`/`@Immutable` without a measured problem.
  Hoist state, don't allocate new parameter objects per recomposition, use `derivedStateOf` for fast-changing derived values.
- Background work: none in the kit. Apps follow `docs/guides/android.md` (wake-lock vital).

## This app

<!-- Child apps: your own agent notes go below this line. Sync never conflicts with this section. -->

This is Tiny Agents for Android, the native client of the tiny-agents server in the parent repo. It is Android
only (`ios/` is excluded from sync). The app guide is `docs/app/README.md`.

- **Where code goes.** Screens, ViewModels, the API client, stores and the chat reducer: `android/app/`. The RFB
  (VNC) client and viewer: `android/vnc/`. The xterm emulator and view: `android/terminal/`. The two protocol
  modules take byte streams and know nothing about tiny-agents; wiring them to the server stays in
  `android/app/`.
- **Wire types** in `android/app/src/main/kotlin/groot/mobile/data/api/` mirror the server's
  `apps/web/src/shared/api/` and `apps/web/src/shared/bot-stream.ts` field for field. When a server type changes,
  change the Kotlin type in the same change.
- **Wire fixtures.** `android/app/src/test/resources/wire/` holds what the server answers for each endpoint the app
  parses, written by `tests/server/mobile/wire-fixtures.test.ts` in the parent repo, which fails when a response
  changes until `pnpm mobile:fixtures` rewrites them. `WireFixturesTest` parses each with the app's `from(...)`
  parsers, listed in its `PARSERS`, and fails on a key the parser requires that the fixture lacks or a fixture key the
  parser never reads and `IGNORED` does not list. A field the server may leave out is read with an `…OrNull` reader.
  `enums.json` there holds every value of the states the app has types for. A value without a case fails
  `WireFixturesTest`; at run time it becomes the type's `Unknown` case, never a default that names another state.
  ADR 0148 lists the enums that are still strings.
  `ApiPathsTest` writes every JSON body the app sends to `android/app/src/test/resources/wire-requests.json`
  (`WIRE_REQUESTS_UPDATE=1`), and `tests/server/mobile/request-bodies.test.ts` sends each to its route.
- **Chat rules** in `android/app/src/main/kotlin/groot/mobile/data/chat/` are ports of the web client's
  `lib/chat-session.ts`, `lib/tool-call-text.ts`, `lib/tool-call-view.ts` and `lib/attachment-notes.ts`. Change
  both clients together. The words of a vault approval, a sign-in request and an approval note are held to the web's:
  `pnpm mobile:fixtures` records them in `approval-words.json` and `ApprovalWordsTest` checks them.
- **Task words** in `android/app/src/main/kotlin/groot/mobile/data/tasks/TaskInbox.kt` are a port of the web
  client's `lib/task-inbox.ts` and its state and hand-off labels. `pnpm mobile:fixtures` records the web's words in
  `task-words.json` and `TaskWordsTest` checks them.
- **A call that may fail inside a coroutine** uses `attempt { … }` (`data/Attempt.kt`), never `runCatching`, which
  also catches the cancellation and lets the cancelled work go on. `AttemptTest` holds this.
- **Every app change ships a release.** Any change under `android/` runs, from the tiny-agents root,
  `pnpm mobile:bump <minor|patch> "what changed"` (minor for a feature, patch for a fix), which sets `VERSION_CODE`
  and `VERSION_NAME` in `android/version.properties`, the same version in `package.json`, and a `CHANGELOG.md` entry,
  in the same change. `.github/workflows/mobile-release-hub.yml`
  publishes a new APK only when `VERSION_CODE` changes on main, so without the bump the change never reaches phones.
- **Live-server tests.** In the tiny-agents repo run
  `.agents/skills/verify-tiny-agents/scripts/ta-verify.mjs up` (add `--sandbox` with a sandbox), then in
  `android/`:
  `TINY_AGENTS_URL=http://localhost:3100 ./gradlew :app:testDebugUnitTest --tests groot.mobile.LiveServerTest --rerun`.
  `SandboxLiveTest` also needs `TINY_AGENTS_SANDBOX=1`. Without these variables both tests are skipped.
