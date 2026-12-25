# No release: trim client test imports and worker isolation

Internal test-suite speedup with no user-facing behavior change:

- Dropped the eager `beforeAll(() => import("@/lib/markdown-view"))` preload from `tests/client/setup.ts`.
- Added an in-memory `GET /streams` SSE transport in `tests/client/fakes/api.ts` (wired through `tests/client/fakes/sse.ts`) and moved `cleanup()` before `dropOpenStreams()` in `tests/client/shared-setup.ts`, so tests using SSE, real Markdown, or `sonner` spies run in the shared `client` project instead of `client:isolated` (`tests/isolated-suites.ts`).
- Replaced `@groot/ui` barrel imports with explicit `@groot/ui/*` subpath imports in client components and tests.
