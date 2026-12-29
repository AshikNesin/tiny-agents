# ADR 0155: Live voice calls run over GPT-Live in a self-contained `calls` plugin

- Status: **accepted** (builds on [0060](0060-a-small-core-and-plugins.md), [0107](0107-a-steer-gets-its-own-answer.md), [0122](0122-a-plugin-gives-to-slots.md), [0123](0123-a-plugin-has-a-page-half.md), [0139](0139-a-feature-is-a-plugin-and-a-service-stays-in-the-core.md), [0144](0144-the-autonomy-dial-also-sets-the-chats-trust.md), [0149](0149-a-status-changes-only-through-its-machine.md))
- Date: 2026-12-26

## Context

The existing `dictation` plugin transcribes speech into the message box with a
local model, which turns every exchange into turn-based text. Real-time voice
calls need full-duplex audio (interrupting mid-sentence, backchannels, standby,
redial, and spoken approvals) while keeping the owner's existing bot — with its
model, tools, memory and permission gate — as the single brain, and keeping the
core free of call-specific schema, flags or hooks.

Voice calls also introduce a new third party that hears the owner's audio and
receives recent chat context and spoken answers, and allow spoken consent for a
bounded set of tool classes.

## Decision

- **Self-contained core plugin `apps/web/src/core-plugins/calls/`.**
  Voice calls carry their own on/off switch (`enabled`, off by default) and
  spoken-approval switch (`approveByVoice`, on by default) in
  `apps/web/src/core-plugins/calls/server/calls.settings.ts`. Turning `enabled`
  off ends any active call. Only the owner can use voice calls, and bots shared
  with guests are refused.
- **`VoiceLine` port with a GPT-Live adapter.**
  `apps/web/src/core-plugins/calls/server/voice-line.ts` defines the engine port
  and `apps/web/src/core-plugins/calls/server/providers/openai.ts` implements it over
  OpenAI's `/v1/live/sessions` WebRTC + sideband WebSocket API with client
  delegation, standby (`wake_policy: { type: "speech" }`, `idle_timeout_s: 20`),
  `session.paused`/`session.resumed` mapping, and delivery tracking via
  `session.commentary.appended` and `context_injection_incomplete`. The browser
  connects media directly to OpenAI; the OpenAI key stays on the server and
  resolves through `vaultCredentials` in
  `apps/web/src/server/api/models/models.config.ts`.
- **Plugin-local state, machine, and lifecycle.**
  Call status transitions only through `voiceCallMachine`
  (`apps/web/src/core-plugins/calls/machine.ts`). Open call state and per-day
  spend persist in the existing `kv` table under `CALLS:` keys
  (`apps/web/src/core-plugins/calls/server/calls.store.ts`), pruning old spend
  days on write and cleaning up stale open sessions on boot. Sign-out from any
  device ends a live call by checking `users.tokenVersion` on the controller's
  periodic tick (plus client hang-up when signed out); deleting a bot ends its
  call via `holdLiveAccess`.
- **Transient call context via `model.before`.**
  `callsPlugin` uses the generic `model.before` plugin hook
  (`CallController.beforeModel` in
  `apps/web/src/core-plugins/calls/server/call-controller.ts`) to append one
  trailing user-role app note (recent call lines, transcription warning, and
  spoken-first formatting guidance) only to the outbound model request. Hand-offs
  are stored as plain owner messages, so the permission gate, auto-review, chat
  view, search, titles, memory and queue never see the app note and the prompt
  prefix cache stays intact.
- **Redial and standby.**
  `apps/web/src/core-plugins/calls/server/calls.redial.ts` and
  `apps/web/src/core-plugins/calls/server/calls.standby.ts` provide one redial
  path (`POST /calls/redial`) for dropped lines, session limits, waking from
  standby to speak, and page reload within the page-gone window. Active and
  standby seconds accumulate across sessions; old or superseded sessions close
  immediately; undelivered spoken replies replay once and delivered ones do not;
  hang-up wins every race.
- **Deterministic spoken approvals and questions.**
  `apps/web/src/core-plugins/calls/server/calls.approvals.ts` handles spoken
  approval for `prepare` and `commit` (with `intent`) calls only, guarded by
  the required `approveByVoice` setting. No model ever decides an approval. A
  spoken yes counts only when one prompt is open for that exact `taskId`, the
  voice has spoken after the prompt with valid `start_ms`/`end_ms`, the owner's
  words start after that speech without overlap, the owner stays quiet for
  1.2 s, and the deterministic parser matches a clear yes. Decisions go through
  `openBotChat(...).decide` after re-checking pending status and eligibility.
  `always` class, vault uses, credential requests, takeovers, sign-ins,
  `save_skill`, missing-intent `commit` calls and "Always allow" stay screen
  only. Single-question `ask_owner` cards are read aloud and answered via
  `openBotChat(...).answer`; multi-question cards stay on screen.
- **Busy-work sorting, opening briefing, closing check, and browser ducking.**
  While the bot is busy, `calls.classifier.ts` uses `createSideCaller` (existing
  `chat_title` role, 1.5 s limit) to classify hand-offs into `steer`, `cancel`
  or `status` (defaulting to `steer` on error/timeout). Opening briefings pull
  waiting items through `apps/web/src/core-plugins/tasks/server/public.ts`
  (`listOwnerWaitingTasks`) on initial pickup only. At hang-up, unhanded owner
  words get one small-model check to add a plain `"Not passed to the bot: ..."`
  line to the call row when a work request was missed. In the browser,
  `apps/web/src/core-plugins/calls/web/audio-ducking.ts` lowers remote playback
  volume during owner speech above the echo baseline without touching mic audio
  sent to OpenAI.
- **Two generic core page slots.**
  `apps/web/src/client/lib/web-slots.ts` provides `ShellBars` (drawn by
  `AppShell` above the page) and `ChatHeaderActions` (given the bot by
  `ChatPaneHeader`).

## Consequences

- Call audio, recent chat history, memory snapshot (when enabled), opening
  briefing titles and spoken replies go directly to OpenAI on the owner's chosen
  `api.openai.com` account; `docs/reference/threat-model.md` records this
  boundary and the spoken-approval controls.
- `packages/agent` needs no call-specific submission field; spoken messages look
  like normal owner messages in the chat transcript.
- An `error` event from GPT-Live is a refused command, not the end of the call.
  Only a closed session/sideband (after redial exhausts) or explicit hang-up
  ends it.
- Waiting on the owner's answer is quiet, not working, so the 5-minute idle
  hang-up still applies while awake or on standby.
- Floating windows, media-key mute, parallel jobs as tasks, and Android remain
  for later steps.

## Alternatives considered

- **Add a `spoken` field to `packages/agent` and a `voice_calls` SQL table.**
  Rejected in favor of keeping the calls plugin self-contained via `model.before`
  and `kv`, leaving core packages and migrations untouched.
- **Let the voice model approve tool calls or summarize approvals.**
  Rejected because the voice model is an untrusted third-party model that cannot
  sit inside the permission gate.
- **Give the voice model the bot's tools directly.** Rejected because it would
  bypass the tool permission gate and split memory and chat history.
- **Relay audio through the tiny-agents server.** Rejected because direct
  browser-to-OpenAI WebRTC gives lower latency and uses browser echo
  cancellation without adding media load to a single Node process.
