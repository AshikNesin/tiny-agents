# ADR 0155: Live voice calls run over GPT-Live behind a `VoiceLine` port

- Status: **accepted** (builds on [0060](0060-a-small-core-and-plugins.md), [0122](0122-a-plugin-gives-to-slots.md), [0123](0123-a-plugin-has-a-page-half.md), [0139](0139-a-feature-is-a-plugin-and-a-service-stays-in-the-core.md), [0149](0149-a-status-changes-only-through-its-machine.md))
- Date: 2026-12-26

## Context

The existing `dictation` plugin transcribes speech into the message box with a
local model, which turns every exchange into turn-based text. Real-time voice
calls need full-duplex audio (interrupting mid-sentence, backchannels, low
latency) while keeping the owner's existing bot — with its model, tools, memory
and permission gate — as the single brain.

Voice calls also introduce a new third party that hears the owner's audio and
receives recent chat context and spoken answers, and need a shell-level call bar
that survives navigation across pages.

## Decision

- **Core plugin `apps/web/src/core-plugins/calls/` behind its own feature switch.**
  Voice calls are gated by the `voiceCalls` switch in
  `apps/web/src/server/api/options/features.ts`, off by default and separate
  from `voice` (dictation). Only the owner can use voice calls, and bots shared
  with guests are refused.
- **`VoiceLine` port with a GPT-Live adapter.**
  `apps/web/src/core-plugins/calls/server/voice-line.ts` defines the engine port
  and `apps/web/src/core-plugins/calls/server/gpt-live.ts` implements it over
  OpenAI's `/v1/live/sessions` WebRTC + sideband WebSocket API with client
  delegation. The browser connects media directly to OpenAI; the OpenAI API key
  is resolved through `vaultCredentials` in
  `apps/web/src/server/api/models/models.config.ts` and never leaves the server.
- **Server-owned rules in `CallController`.**
  `apps/web/src/core-plugins/calls/server/call-controller.ts` owns the one
  active call per install, hand-offs (`whenBusy: "steer"`), first-paragraph
  spoken replies, throttled tool-label progress notes, status notes, on-screen
  approval/question announcements, idle/page-gone/sign-out/daily-limit hang-ups,
  the posted `"Call"` summary row, and boot cleanup of stale rows. Every string
  sent to the voice engine passes through `secretRedactor.scrub` and the byte
  clamp in `apps/web/src/core-plugins/calls/server/calls.text.ts`.
- **`spoken` on `EngineSubmission` and `ChatMessage` keeps call context out of
  the gate.**
  `packages/agent/src/engines/pi.ts` appends call context only to the
  model-facing content while storing the owner's own words in `ownerText`.
  `userMessagesOf`, `gateUserMessages`, `deriveChat` and `queuedOf` in
  `packages/agent/src/transcript.ts` read `ownerText`, so the permission gate,
  auto-review, chat view, search, titles and memory see only what the owner
  said.
- **Two new page slots and one state machine.**
  `apps/web/src/client/lib/web-slots.ts` adds `ShellBars` (drawn by `AppShell`
  above the page) and `ChatHeaderActions` (given the bot by `ChatPaneHeader`).
  Call status transitions only through `voiceCallMachine`
  (`apps/web/src/shared/machines/voice-call.ts`) and `transition()`.

## Consequences

- Call audio, recent chat history, memory snapshot (when memory is enabled on
  the bot) and spoken replies go directly to OpenAI on the owner's chosen
  `api.openai.com` account; `docs/reference/threat-model.md` records this
  boundary.
- Approvals and questions are announced aloud and answered on screen in step 1;
  spoken consent, standby, redial and floating windows are deferred to later
  steps without dead code.
- Browser WebRTC state lives outside React components in
  `apps/web/src/core-plugins/calls/web/call-session.ts`, so navigating between
  pages keeps the call open.

- An `error` event from GPT-Live is a refused command, not the end of the call.
  Only a closed session or sideband ends it.
- A call that waits on the owner's answer is quiet, not working, so the idle
  hang-up applies: an unanswered approval must not keep a paid line open.
- A line the voice cannot say in one append is cut and points to the chat.
- A call still ends when its connection drops. Redial, standby and spoken
  approvals are in `docs/research-notes/voice-calls/design.md`, and
  `notes/step-0-results.md` beside it has what a real call measured.

## Alternatives considered

- **Give the voice model the bot's tools directly.** Rejected because it would
  bypass the tool permission gate and split memory and chat history.
- **Extend the `dictation` plugin.** Rejected because dictation is a local
  composer input control with no WebRTC, sideband or call lifecycle.
- **Relay audio through the tiny-agents server.** Rejected because direct
  browser-to-OpenAI WebRTC gives lower latency and uses browser echo
  cancellation without adding media load to a single Node process.
