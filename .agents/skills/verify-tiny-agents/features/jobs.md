# Background jobs

The owner watches the background queue on `/jobs`: per-state counts that filter the list, a table of jobs with a row menu, a detail page per job with its overview, payload, output, error and logs, and the lifecycle buttons the job's state allows (Cancel, Resume, Retry, Re-run, Delete). The app's own recurring jobs (`routines-tick` every minute, the nightly `memory-tidy` and `code-review-prune`) are the everyday rows.

## Sub-features

- `jobs-list` lists jobs as rows named `Job <name> (<first 6 of id>)` with a status badge.
- `jobs-filter` filters by state from the stat tiles (`Created`, `Failed`, …) or the state tabs; the URL carries `?state=`; a filtered view offers `Purge <State>`.
- `jobs-row-link` opens a job's detail from its row (currently broken, see Gotchas).
- `jobs-detail` shows title, state badge, id, Overview (Priority, Retries, Run At, Started, Completed, Duration), Data, Output, Error and Logs (`No logs available` when empty).
- `jobs-cancel-resume` cancels a queued job and resumes it (it then runs at once and the page polls it to Completed).
- `jobs-add` queues a job from `Add Job` (type picker + JSON payload) with a `View job (<id>)` toast link.
- `jobs-rerun` a completed job offers Re-run (no Cancel, no Retry); Re-run queues a copy with the same data, which runs, and keeps the original.
- `jobs-failed` shows a failed job's Error card with Retry and Re-run (not driven: see Gotchas).
- `jobs-delete` deletes from the row menu or the detail page after confirming.
- `jobs-not-found` shows `Job Not Found` with `Back to Jobs` for an unknown id.

## How to get to it (user POV)

- Only by URL: `/jobs` is not in the sidebar, the account menu or the ⌘K palette.
- Detail: `/jobs/<queueName>/<jobId>` (the route the app mounts, e.g. `/jobs/routines-tick/<uuid>`).
- A real job: the `routines-tick` schedule queues one every minute, and it completes within seconds. A job that stays `Created` long enough to drive needs `POST /api/v1/jobs` with `options.delaySeconds`.

## Driving it with ta-verify

Preconditions:

- Baseline run, doctor OK, signed in. Both job types the journey runs are real: `routines-tick` (fires routines already due, so running it early is harmless) and `code-review-prune` (a verify instance has no review checkouts to prune).

- **Armed job.** Setup (API): `POST /api/v1/jobs` `{ jobName: "routines-tick", data: { verify: <stamp> }, options: { delaySeconds: 3600 } }`; state `created`.
- **List and filter.** `/jobs`: heading `Jobs`, row `Job routines-tick (<short>)` with status `Created`. Stat tile button `Created …` → URL `state=created`, heading `Created jobs`, button `Purge Created`.
- **Row link.** Link `View details for job routines-tick (<short>)` opens the detail page.
- **Detail.** `/jobs/routines-tick/<id>`: heading `routines-tick`, the id, `Created`, `Overview`, `Retries`, the stamp in Data, `No logs available`; buttons `Cancel` and `Delete`, no `Retry`.
- **Cancel / Resume.** `Cancel` → toast `Job has been cancelled`, buttons `Resume` + `Retry`, API state `cancelled`. `Resume` → toast `Job has been resumed`; the tick runs and the page polls to `Completed` with `Re-run`; API state `completed`.
- **Add Job.** `Add Job` → dialog `Add New Job`: payload editor (CodeMirror) `{"verify": "<stamp>", "via": "add-job"}`, button `Job type` → menuitem `code-review-prune`, `Add Job`. Toast `Job has been added to the queue.`; the job reaches `completed`. The toast link `View job (<short>)` opens it. Its detail shows `Completed`, the payload, `Re-run` and `Delete`, no `Cancel` or `Retry`.
- **Re-run.** On that detail page `Re-run` → toast `Job re-run created.`; a new `code-review-prune` job with the same data exists and completes; the original stays `completed`.
- **Delete.** `/jobs?state=completed`: heading `Completed jobs`, row menu `Actions for job code-review-prune (<short>)` on the copy → `Delete` → alertdialog `Delete job code-review-prune (<short>)?` → `Delete`; toast `Job has been deleted`; API 404. Detail `Delete` on the original → confirm → back on `/jobs`; API 404.
- **Not found.** `/jobs/routines-tick/00000000-0000-4000-8000-000000000000` → `Job Not Found`, `Back to Jobs`.
- **Proof.** `ta-verify drive $S/journeys/jobs.mjs` → `jobs/list`, `jobs/filtered-created`, `jobs/detail-created`, `jobs/detail-cancelled`, `jobs/detail-resumed-completed`, `jobs/detail-completed`, `jobs/detail-rerun`, `jobs/not-found`, plus `jobs/bug-N` for each known bug.

## Gotchas

- Regression check for #169 (fixed 2026-11): the kit links to `/jobs/<id>` (row link, `View job` toast after Add Job, `View new job` after Re-run), which the app now mounts beside `/jobs/:queueName/:jobId`; before the fix those links fell through to `/chats`. Two steps assert the links open the job.
- `Resume` and `Retry` set the run time to now: the job runs on the queue's next poll.
- No job type the app registers fails on demand since routines stopped queueing a `routine-fire` job per occurrence (ADR 0085), so the Failed state, its Error card and Retry on a failed job are not driven here. A job name with no handler stays `Created` forever instead of failing.
- `routines-tick` adds a completed row every minute: find your rows by id or by the stamp in their data, never by position or count. The journey's last cleanup deletes every job carrying its stamp.
- Type the payload with `keyboard.insertText` (CodeMirror auto-closes quotes on `type()`), and edit the payload before opening the `Job type` menu: the menu's focus return can swallow the editor click.
- Jobs are global to the instance; filter by your own ids, not by counts.
