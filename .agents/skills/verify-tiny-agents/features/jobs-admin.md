# Jobs admin

On `/jobs` the owner also has the queue's bulk and maintenance tools: Retry a failed or cancelled job, select several rows and re-run them together, schedule a job type on a cron (listed in a Scheduled jobs panel where it can be edited and cancelled), and purge every job in one state. Each destructive or bulk action asks for confirmation and reports its outcome in a toast.

## Sub-features

- `jobs-retry` a retryable (failed or cancelled) job's detail page offers `Retry`: toast `Job has been queued for retry`; the same job runs now (it gets a start time and completes).
- `jobs-bulk-rerun` row checkboxes `Select job <name> (<short>)` (and `Select all`) show `Rerun <n>`; alertdialog `Re-run <n> selected jobs?` → `Re-run`: toast `Successfully triggered re-run for <n> of <n> jobs.`, one new job per selected row with the same payload, originals unchanged, selection cleared.
- `jobs-schedule` header `Schedule` → dialog `Schedule recurring job`: `Job type` picker (job types seen in the queue plus registered handlers), `Cron expression`, `Job data (JSON)` → `Schedule job`: toast `Job has been scheduled`.
- `jobs-scheduled-panel` section `Scheduled jobs` (`<n> total`) lists name, cron, timezone (`Server time`) and data, with `Edit schedule <name>` (dialog `Edit scheduled job`, name locked, `Save changes`, toast `Scheduled job has been updated`) and `Cancel schedule <name>` (alertdialog `Cancel scheduled job "<name>"?` → `Cancel schedule`, toast `Scheduled job has been cancelled`). Hidden when there are no schedules.
- `jobs-purge` a state-filtered list offers `Purge <State>`: alertdialog `Purge all <State> jobs?` → `Purge`: toast `Purged <n> <State> jobs`, empty state `No <state> jobs`.

## How to get to it (user POV)

- Only by URL: `/jobs` (not in the sidebar, account menu or ⌘K). A state: `/jobs?state=cancelled` or the state tabs/tiles.
- A job: its row link `View details for job <name> (<short>)` → `/jobs/<jobId>`.

## Driving it with ta-verify

Preconditions:

- Baseline run, doctor OK, signed in. Setup (API): three `routines-tick` jobs A, B, C with `{ verify: <stamp>, n: 1|2|3 }` and `delaySeconds: 3600`, each cancelled through `POST /api/v1/jobs/<id>/cancel`, and one `memory-tidy` job with `delaySeconds: 3600` that stays Created. Only a registered type can be queued or scheduled (`JOB_NOT_REGISTERED`), so the drive borrows the app's own `memory-tidy` schedule and the cleanup puts it back.

- **Retry.** `/jobs?state=cancelled` (heading `Cancelled jobs`) → row link of job A → `/jobs/<id>`, heading `routines-tick`, `Retry` and `Resume`. Click `Retry`: `POST /api/v1/jobs/<id>/retry` 200, toast; the API shows the job `completed` with a `startedAt` (it had none); after a reload the page shows `Completed` and `Re-run`, no `Retry`.
- **Bulk re-run.** Setup (API): retry B too, so it completes. `/jobs?state=completed`, tick A and B, `Rerun 2` → confirm → `POST /api/v1/jobs/bulk-rerun` answers both ids `success: true` with `newJobId`s; toast; `Rerun …` gone. The copies complete too (same payloads `n` 1 and 2); A and B stay `completed`; all four rows listed.
- **Schedule.** `/jobs` → `Schedule` → payload `{"verify": "<stamp>"}` (CodeMirror, `keyboard.insertText`), `Cron expression` `0 3 1 1 *`, `Job type` → menuitem `memory-tidy` → `Schedule job`: `POST /api/v1/jobs/schedule` 201, toast, `GET /api/v1/jobs/schedule` has it. Reload: panel `Scheduled jobs` shows the cron and data.
- **Edit + cancel.** `Edit schedule memory-tidy`: `Job type` disabled, cron prefilled → `0 4 1 1 *` → `Save changes`; the API has one row with the new cron. `Cancel schedule …` → confirm → `DELETE /api/v1/jobs/schedule/<name>` 200, toast, gone from panel and API; the parked job is still `created`.
- **Purge.** Guard: every job in `GET /api/v1/jobs?state=cancelled` carries this drive's stamp (exactly C); snapshot the ids of all other jobs. `/jobs?state=cancelled` → `Purge Cancelled` → confirm → `DELETE /api/v1/jobs/state/cancelled` → `count: 1`, toast `Purged 1 Cancelled jobs`, `No cancelled jobs`; C is 404; every snapshotted job (A, B, the copies and the parked one) still exists.
- **Proof.** `ta-verify drive $S/journeys/jobs-admin.mjs` → `jobs-admin/cancelled-detail`, `retried`, `bulk-rerun-confirm`, `bulk-rerun-done`, `scheduled-panel`, `schedule-cancelled`, `purge-confirm`, `purged`. Cleanup deletes every job with the stamp or the parked name and the schedule if a step failed first.

## Gotchas

- Purge deletes **every** job in that state on the instance, not only yours. The journey refuses (guard step) when the Cancelled list holds a job it did not create; never purge `created`/`completed` on a shared run.
- No job type the app registers fails on demand since routines stopped queueing a `routine-fire` job per occurrence (ADR 0086), so Retry and Purge are driven on cancelled jobs, bulk re-run on completed ones, and a failed job is not driven.
- Which states each action takes is `JOB_ACTIONS` in `packages/jobs/src/lifecycle.ts`: a cancelled job can be retried but not re-run.
- Schedules are keyed by job name (one per name, saving again replaces it). Use a stamped job type of your own so a real schedule is never replaced or cancelled, and a cron that cannot fire during the drive.
- A job type appears in the pickers only when a handler is registered or a job of that name exists. The API refuses to queue or schedule an unregistered type (`JOB_NOT_REGISTERED`).
- The panel renders a desktop grid plus phone cards (hidden, still in the DOM) and the name also labels the parked job's row: identify the panel by its `Edit schedule`/`Cancel schedule` buttons and use `first()` for cron and data text. The buttons show on row hover.
- Toasts stack; wait on the API response or state, not on a toast that may sit under a newer one.
- Detail and list basics, Cancel/Resume, Add job, single Re-run and Delete are in `jobs.mjs`.
