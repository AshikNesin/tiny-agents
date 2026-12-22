# ADR 0119: The app sorts its own errors and asks for fixes

- Status: **accepted** (builds on
  [0101](0101-t3-code-work-goes-to-the-orchestrator-thread.md),
  [0113](0113-a-coding-result-is-checked-against-github.md) and
  [0115](0115-logs-export-over-otlp-from-settings.md))
- Date: 2026-12-22

## Context

A bot turn that failed on a bug showed its error in one thread and stopped
there. The owner had to notice it, copy it and ask for a fix. Most of what the
log holds at warning level is not a bug: scanners asking for `/.env`, pages
opened while signed out, a wrong value in a form.

## Decision

- **Errors are caught inside the app.** `startCapture`
  (`server/api/self-heal/self-heal.capture.ts`) listens with `addLogForwarder`
  and saves warnings and errors in `self_heal_problems`, one row per kind. The
  kind is a fingerprint of the error with ids, numbers and URLs taken out
  (`sortRecord`). It works with log export off or the collector down. A fatal
  error is saved at once, because the process is about to exit.
- **Rules drop the noise, a model sorts the rest.** Request lines under 500,
  unknown routes, slow-job warnings and stopped replies are counted and
  dropped. A new `self_heal` model role judges each new kind as expected,
  temporary, the owner's setup, a bug, or unsure. The model has no tools, the
  evidence is quoted as data, and an answer that can't be read asks the owner.
  The owner's own decisions are shown to it as examples.
- **A bug goes to T3 Code** through the same client, result schema and GitHub
  check as a bot's coding work. It has its own `self_heal_fixes` table: a
  `handoffs` row belongs to a bot, and making `bot_id` nullable means
  rebuilding that table in a migration, where SQLite's cascade would delete
  every hand-off run.
- **The owner lets it merge its own fixes** when they are small and CI is
  green. The request says that migrations, sign-in, the vault, payments and
  deletes wait for the owner. The app only asks; the orchestrator merges.
- **A fix has to prove itself.** Once a new build runs, the kind is watched for
  a day. If it returns, one more try is sent, then it is the owner's. A kind
  that was rare before ends as "fixed, not proven", because a quiet day says
  little about it.
- **Limits.** One fix at a time, a daily number from Settings, two tries for
  each kind. Self-heal never catches its own errors; it tells the owner.
- **On by default only where T3 Code is connected**, until the owner uses the
  switch. Off, errors are still collected, and a fix already sent is still
  followed.

## Consequences

- The log text a sample keeps has emails, long numbers and URL paths masked
  before it is stored. It can still quote a provider's error, so the request
  forbids putting any of it in code, commits or pull requests.
- The loop is a timer in the plugin, not a job: a job each minute would write
  1,440 job rows and three times as many log lines a day.
- "A new build runs" is read from the release name, so an install without one
  starts the watch at once.
- A stuck chat is linked from the page but never retried by itself.

## Alternatives considered

- **Reading the log collector on a schedule.** It would tie the feature to one
  product and stop when the collector does. The request names a log search
  instead, for whoever fixes the bug.
- **Sending every error to the coding agent to sort.** It costs far more than a
  small model for noise that rules mostly remove.
- **Acting on a verdict only after a week of review.** The owner chose to start
  at once; the limits and the switch bound a wrong verdict.
