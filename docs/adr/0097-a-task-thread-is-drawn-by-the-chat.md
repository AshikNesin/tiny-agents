# ADR 0097: A task's thread is drawn by the chat's own transcript and composer

- Status: **accepted** (amends [0088](0088-a-task-is-handed-work-with-its-own-thread.md) and [0089](0089-home-is-the-landing-page-and-a-task-has-a-page.md))
- Date: 2026-12-14

## Context

ADR 0089 gave a task a page that showed "the tool names of each reply"
(`TaskThreadMessage.tools`) beside its own bubbles and a bare reply box. The
same ADR rejected a second, simpler transcript for code because two renderers
of the same data drift apart, and they did: a Code run the bot started showed
as a raw `/code/t/…` path instead of the hand-off card, a "Reply from GitHub"
showed its markdown as plain text, a vault approval or a credential request
did not show at all, and the reply box took no files. The owner asked for one
consistent UI.

## Decision

- **The thread endpoint returns whole chat messages.** Each
  `TaskThreadMessage` is the runtime's `ChatMessage` (tool calls, attachments,
  peer, status) plus the flat `failed` and `tools` fields the phone app reads.
- **The task page draws it with the chat's `Transcript`**, so every card the
  chat shows (Code hand-off, approval, question, vault, artifact, reply from
  another bot or GitHub) shows on a task, answered through the task's own
  endpoints (`useTaskOwnerActions`). Home's in-place waits use the same cards.
- **The reply box is `ChatComposer`**, with the task's own draft key, files
  and tool picks. @mentions are off there, since a task reply does not deliver
  them. `POST /tasks/:id/stop` stops the turn, like the chat's stop button.
- **"Always allow" and vault grants work on a task.** `rememberApproval` in
  `chats.service.ts` is shared by the bot's chat and the task's approval route.
  This replaces the 0088 consequence that kept them in the bot's chat.
- **One strip of view tabs.** `PaneTabs` draws the Code workspace's panes, a
  task's thread and code runs, Home's filters and the other in-page tab strips.
  Lint R31 refuses a hand-rolled `role="tablist"` elsewhere in the client.

The thread is still polled while a turn runs (0089); it does not stream.

## Consequences

- A thread response is larger: whole messages instead of names. It is still
  capped at the last `THREAD_MESSAGES`.
- A tool's screenshot in a task's thread is served by the task's own image
  route (`taskToolImage` in `shared/api/tasks.ts`), because the bot's route
  reads its main chat.

## Alternatives considered

- **Keep the task's renderer and add the missing cards to it.** Every new card
  would need adding twice, which is how the gap opened.
