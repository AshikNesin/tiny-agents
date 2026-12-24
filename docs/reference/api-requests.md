# API request recipes

Copy-ready `curl` snippets for the core endpoints (auth, users, health,
routines, jobs, storage, app settings, passkeys), with the status code each
one returns. Responses use the envelope `{ success: true, data }`; errors are
`{ success: false, error: { code, message, details } }`. `pnpm routes --json`
lists every route.

```bash
BASE=https://tiny-agents.localhost   # http://localhost:3000 under PORTLESS=0
ADMIN_KEY=dev-only-admin-key      # ADMIN_AUTH_KEY (the dev default)
```

> Everything under `/api/v1` except password login, passkey login and first-run
> setup needs a JWT. The login response sets an httpOnly `token` cookie for browsers and returns the
> token for scripts: pass it as `Authorization: Bearer $TOKEN`. Two surfaces
> need more: the jobs API answers only an admin's session, and user management
> uses the admin key instead (`X-Admin-Auth-Key`).

## Get a token

```bash
# 200 → { token, user: { id, email, name, isAdmin } }
TOKEN=$(curl -s -X POST $BASE/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"demo@example.com","password":"demo@example.com"}' | jq -r .data.token)
```

Wrong credentials → `401`; more than 20 attempts in 15 minutes → `429`.

## Health

```bash
curl $BASE/health   # 200 { status: "ok", timestamp } — 503 while shutting down
curl $BASE/ready    # 200 { ready: true }
```

## Users and sessions

```bash
# Create a user (admin key) → 201; duplicate email → 409
curl -X POST $BASE/api/v1/auth/users \
  -H "Content-Type: application/json" -H "X-Admin-Auth-Key: $ADMIN_KEY" \
  -d '{"email":"new@example.com","password":"at-least-6-chars","name":"New User"}'

# List users (admin key) → 200
curl -H "X-Admin-Auth-Key: $ADMIN_KEY" $BASE/api/v1/auth/users

# Current user (JWT) → 200
curl -H "Authorization: Bearer $TOKEN" $BASE/api/v1/auth/me

# Logout (JWT; ends every session of the account) → 200
curl -H "Authorization: Bearer $TOKEN" -X POST $BASE/api/v1/auth/logout
```

Missing admin header → `401`; wrong key → `403`.

## Routines (JWT)

```bash
# A bot to run the routine; take an id from the list → 200
curl -H "Authorization: Bearer $TOKEN" $BASE/api/v1/bots

# List → 200
curl -H "Authorization: Bearer $TOKEN" $BASE/api/v1/routines

# Create → 201 with nextFireTimes; empty name, bad schedule or unknown bot → 400
curl -H "Authorization: Bearer $TOKEN" -X POST $BASE/api/v1/routines \
  -H "Content-Type: application/json" \
  -d '{"botId":"'$BOT_ID'","name":"weekday-digest","prompt":"Summarize HN, only new things.","schedule":{"kind":"cron","expr":"0 9 * * 1-5"}}'

# Read → 200; unknown id → 404
curl -H "Authorization: Bearer $TOKEN" $BASE/api/v1/routines/$ROUTINE_ID

# Update → 200
curl -H "Authorization: Bearer $TOKEN" -X PATCH $BASE/api/v1/routines/$ROUTINE_ID \
  -H "Content-Type: application/json" -d '{"name":"weekday-news"}'

# Pause, resume, run now → 200
curl -H "Authorization: Bearer $TOKEN" -X POST $BASE/api/v1/routines/$ROUTINE_ID/pause
curl -H "Authorization: Bearer $TOKEN" -X POST $BASE/api/v1/routines/$ROUTINE_ID/resume
curl -H "Authorization: Bearer $TOKEN" -X POST $BASE/api/v1/routines/$ROUTINE_ID/run

# Runs of one routine, and the newest across all → 200 { runs }
curl -H "Authorization: Bearer $TOKEN" "$BASE/api/v1/routines/$ROUTINE_ID/runs?limit=5"
curl -H "Authorization: Bearer $TOKEN" $BASE/api/v1/routines/runs/recent

# Delete → 200 { deleted: true }; cancels the pending job
curl -H "Authorization: Bearer $TOKEN" -X DELETE $BASE/api/v1/routines/$ROUTINE_ID

# Webhook routine: make its URL → 200 { url, secret }. "signed" is required (no body → 400).
# signed: true also returns a whsec_ secret, shown once; the old URL and secret stop working.
curl -H "Authorization: Bearer $TOKEN" -X POST $BASE/api/v1/routines/$ROUTINE_ID/hook \
  -H "Content-Type: application/json" -d '{"signed":true}'

# Deliver → 202 { duplicate: false }; same delivery id again → 200 { duplicate: true }
# Unsigned URL: send Idempotency-Key. Signed URL: Standard Webhooks headers, where
# webhook-signature is v1,base64(HMAC-SHA256(secret bytes, "$ID.$TS.$BODY")).
# Missing or wrong signature, or a timestamp more than 5 minutes off → 401.
curl -X POST "$HOOK_URL" -H "webhook-id: $ID" -H "webhook-timestamp: $TS" \
  -H "webhook-signature: v1,$SIG" -d "$BODY"
```

## Jobs (admin session)

Every route answers `403` unless the token belongs to an admin. The first
account created is one.

```bash
# Queue a job → 201 { jobId, jobName, data }. It runs once a handler is
# registered for its name (registerJobHandler); "nightly-report" stands for yours.
curl -H "Authorization: Bearer $TOKEN" -X POST $BASE/api/v1/jobs \
  -H "Content-Type: application/json" \
  -d '{"jobName":"nightly-report","data":{},"options":{"retryLimit":1,"delaySeconds":0}}'

# Schedule with cron (nightly at 3am, optional timezone) → 201.
# Posting again for the same jobName replaces that schedule (this is how you edit one).
curl -H "Authorization: Bearer $TOKEN" -X POST $BASE/api/v1/jobs/schedule \
  -H "Content-Type: application/json" \
  -d '{"jobName":"nightly-report","cron":"0 3 * * *","data":{"days":45},"options":{"timezone":"UTC"}}'

# Schedules: list → 200, remove → 200 (unknown name → 404)
curl -H "Authorization: Bearer $TOKEN" $BASE/api/v1/jobs/schedule
curl -H "Authorization: Bearer $TOKEN" -X DELETE $BASE/api/v1/jobs/schedule/nightly-report

# Dashboard queries → 200
curl -H "Authorization: Bearer $TOKEN" $BASE/api/v1/jobs/stats
curl -H "Authorization: Bearer $TOKEN" $BASE/api/v1/jobs/available
curl -H "Authorization: Bearer $TOKEN" "$BASE/api/v1/jobs?state=completed&name=routine-fire&limit=20"

# One job by id → 200; unknown → 404 JOB_NOT_FOUND
curl -H "Authorization: Bearer $TOKEN" $BASE/api/v1/jobs/$JOB_ID
curl -H "Authorization: Bearer $TOKEN" $BASE/api/v1/jobs/$JOB_ID/logs

# Actions → 200 { success: true }; unknown → 404; not allowed from the job's state → 400
curl -H "Authorization: Bearer $TOKEN" -X POST $BASE/api/v1/jobs/$JOB_ID/retry
curl -H "Authorization: Bearer $TOKEN" -X POST $BASE/api/v1/jobs/$JOB_ID/cancel
curl -H "Authorization: Bearer $TOKEN" -X POST $BASE/api/v1/jobs/$JOB_ID/resume
curl -H "Authorization: Bearer $TOKEN" -X POST $BASE/api/v1/jobs/$JOB_ID/rerun   # 200 { newJobId }
curl -H "Authorization: Bearer $TOKEN" -X DELETE $BASE/api/v1/jobs/$JOB_ID       # 200 { success: true }

# Bulk rerun → 200 [{ jobId, success, newJobId?, error? }]
curl -H "Authorization: Bearer $TOKEN" -X POST $BASE/api/v1/jobs/bulk-rerun \
  -H "Content-Type: application/json" \
  -d '{"jobIds":["'$JOB_ID'"]}'

# Purge every job in a state → 200 { count }
curl -H "Authorization: Bearer $TOKEN" -X DELETE $BASE/api/v1/jobs/state/cancelled
```

A job name nobody registered → `400` `JOB_NOT_REGISTERED`, and `data` the job's
schema refuses → `400` `JOB_PAYLOAD_INVALID` with `details` such as
`{ "data.daysToKeep": ["…"] }`. A bad cron expression → `400`. Which action is
allowed from which state is in `packages/jobs/src/lifecycle.ts`.

## Storage (JWT)

```bash
# List one folder level → 200 (omit folder for the root)
curl -H "Authorization: Bearer $TOKEN" "$BASE/api/v1/storage/files?folder=docs/"

# Upload one or more files (multipart, up to 50) into a folder
# → 200 { uploadedFiles, failedFiles }; > 100 MB → 413
curl -H "Authorization: Bearer $TOKEN" \
  -F "file=@document.pdf" -F "file=@notes.txt" -F "folder=docs/" \
  $BASE/api/v1/storage/files/upload

# Download → 200 raw bytes; missing → 404
curl -H "Authorization: Bearer $TOKEN" \
  "$BASE/api/v1/storage/files/download?filePath=docs/document.pdf" -o document.pdf

# Create a folder → 200 { folderPath: "archive/2026/" }
curl -H "Authorization: Bearer $TOKEN" -X POST $BASE/api/v1/storage/folders \
  -H "Content-Type: application/json" -d '{"folderPath":"archive/2026"}'

# Rename → 200 { newPath }; source missing → 404
curl -H "Authorization: Bearer $TOKEN" -X PUT $BASE/api/v1/storage/files/rename \
  -H "Content-Type: application/json" -d '{"oldPath":"docs/old.pdf","newPath":"docs/new.pdf"}'

# Delete files → 204 (missing files are ignored)
curl -H "Authorization: Bearer $TOKEN" -X DELETE $BASE/api/v1/storage/files \
  -H "Content-Type: application/json" -d '{"filePaths":["docs/document.pdf"]}'

# Delete a folder recursively → 200 { deletedCount }
curl -H "Authorization: Bearer $TOKEN" -X DELETE $BASE/api/v1/storage/folders/archive/2026
```

File and folder paths with a leading, trailing or doubled `/`, or a `.` or
`..` segment, are rejected with `400`; folder paths are normalised to `a/b/`.

## App settings (JWT)

```bash
# All settings → 200
curl -H "Authorization: Bearer $TOKEN" $BASE/api/v1/settings

# One setting → 200; unknown → 404
curl -H "Authorization: Bearer $TOKEN" $BASE/api/v1/settings/app-name

# Create a new key → 201 { key, value, metadata }; a key that exists → 409, its value untouched
curl -H "Authorization: Bearer $TOKEN" -X POST $BASE/api/v1/settings \
  -H "Content-Type: application/json" \
  -d '{"key":"app-name","value":"My App","metadata":{"description":"Shown in the header"}}'

# Create or update → 200 { key, value, metadata: { description?, updatedAt } }
curl -H "Authorization: Bearer $TOKEN" -X PUT $BASE/api/v1/settings/app-name \
  -H "Content-Type: application/json" \
  -d '{"value":"My App","metadata":{"description":"Shown in the header"}}'

# Delete → 204; unknown → 404
curl -H "Authorization: Bearer $TOKEN" -X DELETE $BASE/api/v1/settings/app-name
```

## Passkeys

Passkey flows need the browser (`navigator.credentials`), so drive them from
`passkeyService` in the client. Endpoints and payloads are in
`packages/core/src/passkey/passkey.routes.ts` and `passkey.schema.ts`;
`GET /api/v1/passkey/list` and `DELETE /api/v1/passkey/:id` (`204`) work from
`curl` with a JWT.

## Combined workflow

1. Create a routine for a bot.
2. Run it now with `POST /api/v1/routines/<id>/run`; a moment later
   `GET /api/v1/routines/<id>/runs` lists the run and its status.
3. `GET /api/v1/jobs?name=routine-fire` shows the job that fires it on schedule.
4. Open the Scheduled tab on Home (`/tasks?tab=scheduled`) and `/jobs` in the client to verify.
