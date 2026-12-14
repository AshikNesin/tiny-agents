# ADR 0099: An artifact opens beside the conversation, and the URL names it

- Status: **accepted** (builds on [0053](0053-artifacts-are-tool-written-versions-in-a-sandboxed-frame.md),
  [0083](0083-artifacts-belong-to-the-bot-and-three-tools-edit-them.md) and
  [0097](0097-a-task-thread-is-drawn-by-the-chat.md))
- Date: 2026-12-14

## Context

A UI audit against claude.ai/duet found three gaps in how an artifact is
shown. The bot's chat already opened `ArtifactPanel` beside the transcript,
but only from `xl` up; below that the panel covered the chat. A task's page
drew the same artifact card (ADR 0097), but nothing hosted the panel there,
so its Open button did nothing. And the open artifact lived only in memory:
a reload lost it, a link could not point at it, and Back left the page
instead of closing it.

## Decision

- **The panel is the shared resizable side pane.** `ArtifactSidePane` in
  `pages/code/ResizablePane.tsx` is the Code workspace's `SidePane` with its
  own stored width (`artifact-panel-width`). From `lg` up it sits beside the
  conversation and can be dragged or resized with the keyboard; below `lg`
  it is a full-screen sheet over it.
- **A task's page hosts the panel** beside its thread
  (`TaskThreadWithArtifacts` in `pages/tasks/TaskPage.tsx`). A code run's tab
  does not; it has its own Changes and Pull request panes.
- **The URL names the open artifact.** `useArtifactUrl`
  (`components/artifacts/use-artifact-url.ts`) keeps `?artifact=<id>&v=<seq>`
  and the panel's store in step. Opening pushes a history entry, so Back
  closes the panel; picking a version replaces it; closing goes back over the
  entry it pushed. A link without `v` shows the latest version.
- **The Artifacts page is unchanged.** It still opens the panel over the
  gallery and does not write the URL.

## Consequences

- Reloading a chat or a task with an artifact open reopens it at the same
  version.
- The browser and computer panels still take the chat's side pane over the
  artifact panel; the URL keeps the artifact, which shows again once they
  close.
