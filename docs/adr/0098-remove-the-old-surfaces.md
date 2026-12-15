# ADR 0098: The Code app, the Routines and Traces pages, past chats and the bot's tool settings are removed

- Status: **accepted** (amends [0039](0039-code-threads-and-runs.md),
  [0074](0074-bots-search-past-chats-on-demand.md),
  [0086](0086-routines-run-on-a-one-minute-tick-and-post-into-the-chat.md),
  [0093](0093-answer-on-home-and-the-fourth-level.md) and
  [0097](0097-a-task-thread-is-drawn-by-the-chat.md))
- Date: 2026-12-14

## Context

ADRs 0088 to 0097 made a task the one unit of work: Home lists it, its page
holds its thread, its code runs and its review, and the autonomy dial decides
what a bot may do on its own. The older surfaces still sat beside it: the Code
app with its own thread list, review inbox, files and terminal panes; the
Routines and Traces pages; a chat history menu with New chat; and a bot dialog
with tabs for per-tool permissions, the model, auto-review and YOLO. Each
answered a question the task now answers, so the owner asked for them to go.

## Decision

- **The Code app goes.** A code thread opens on its own page
  (`/code/t/:threadId`, `CodeThreadPage`) and a pull request review on
  `/reviews/:reviewId` (`ReviewTask`), each reached from its task. `/code` and
  `/code/new` go to `/tasks`, and `/code/reviews/:id` to `/reviews/:id`.
  Code goes to T3 Code by default; the task's engine (ADR 0095, ADR 0100) chooses.
- **Routines become the Scheduled tab of Tasks** (`SCHEDULED_PATH` in
  `shared/routines-schedule.ts`). `/routines` goes there. Routines still run
  as ADR 0086 says; only the page moved.
- **The Traces page goes**, with the server's traces API. `/traces` goes to
  `/tasks`. Bots still record their side calls (`bots/llm-calls.ts`).
- **Past chats and New chat go from the chat.** A bot keeps one running chat;
  past chats are found from the command palette's "Past chats" group
  (`past-chat-commands.ts`). Bots still search them on demand (ADR 0074).
- **The bot dialog is one form**: name, Instructions, the autonomy dial, what
  it can reach, and sharing. The per-tool permission, model, auto-review and
  YOLO controls go, from the dialog, the composer and Settings → Tools; the
  dial and action classes (ADR 0096) replace them. A bot whose model left the
  catalog offers "Use the default model".
- **Android follows**: Tasks has Open, Scheduled and Done tabs; the Code,
  Routines, past chat and bot tool screens go; review links open the review.

## Consequences

- Lost with the Code app: the GitHub review-request inbox, review diffs with
  line comments, the Files and terminal panes and their shortcuts.
- Stored per-tool permissions, YOLO defaults and auto-review values stay in
  the database and still apply. The only thing that sets one is "Always
  allow" on an approval card.
- Amended 2026-12-15: "Always allow" was a one-way door, so the bot dialog
  gained a read-and-revoke list, **Runs without asking**
  (`bot-dialog/AllowedToolsSection.tsx`). It shows the tools this bot and
  every bot run without asking, and each chip's ✕ puts the tool back to
  asking first. Every-bot entries are read and revoked through
  `GET /tool-permissions` and `DELETE /tool-permissions/:tool`
  (`botsEndpoints` in `shared/api/bots.ts`). Nothing there adds a
  permission, so the per-tool settings screen stays gone. The toast after
  "Always allow" has Undo and says where the list lives.
- The Android app has no past-chat search.
