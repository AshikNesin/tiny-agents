# Code

A coding thread's own page at `/code/t/<id>` and a pull request's review page at `/reviews/<id>`. There is no Code app: `/code` and `/code/new` go to Home, where threads and reviews are listed beside the tasks.

## Sub-features

- `code-thread` the page has a header with `Back to Home` and the thread's title, then the same views a task's code shows (`Code views`: Work, Changes, Pull request), with no thread sidebar. The transcript streams: thinking, a row per tool call, the answer.
- `code-steer` in a running turn `Enter` steers, `Alt+Enter` queues for its end, a queued message can be sent now or cancelled, and `Escape` leaves the composer, then stops the agent.
- `code-pane` Changes shows the branch against its base; Pull request shows the PR or what it takes to open one.
- `code-review-page` `/reviews/<id>` shows the title, `repo#number by author`, an `Open on GitHub` link, the agent's brief and findings, and `Approve` / `Request changes` (hidden on your own PR). `/code/reviews/<id>` and `/code/review?pr=<link>` land there.
- `code-agent-review` `Review with the agent` writes a brief and findings. A finding's `Add to my review` adds it as a pending comment, `Dismiss` drops it; added findings go out with the verdict.
- Not driven here: Code settings (`/settings/projects`, `/settings/github`), which `tests/client/pages/code-settings.test.tsx` covers.

## How to get to it (user POV)

- Home's rows for a coding thread or a pull request review, ⌘K → a thread's title, or a notification's link.

## Driving it with ta-verify

Preconditions:

- `ta-verify up --demo-agent --fake-github --local-sandbox`, doctor OK. The journey requires all three and reports UNREACHABLE without them. The demo agent stands in for a model: it lists the directory, appends a line to `NOTES.md` and answers; `slow` in a message stretches the turn, `commit` commits the edit, and a review request gets a fixed brief with two findings.

- **Setup.** `POST /api/v1/code/projects` (`acme/web`), then three threads through `POST /api/v1/code/threads`: two that finish, one `slow`.
- **No Code app.** `/code` and `/code/new` land on `/tasks`.
- **Thread page.** `/code/t/<first>`: a title, `Back to Home` to `/tasks`, the answer in `code-transcript`, and no `Threads` navigation.
- **Steer and queue.** In the slow thread the hint under the composer reads `Enter steers · Alt+Enter queues · Esc stops`. Type, `Enter`: the message joins the transcript and the thread still works. Type, `Alt+Enter`: it waits in `code-queued`.
- **Stop.** Cancel the queued message, `Escape` (leaves the composer), `Escape` again: `GET /api/v1/code/threads` reports the thread idle and the transcript ends with `Stopped.`.
- **Views.** `Changes`: `NOTES.md` with the committed line. `Pull request`: `Ready for a pull request. 1 commit on …` and a Create PR button.
- **Review.** Publish the first thread, set the fake pull request's author through the fake GitHub's control server (the app's port + 3: `POST /pulls/<n>`), then `/code/review?pr=<url>` lands on `/reviews/<id>` with `acme/web#<n> by maria`; `/code/reviews/<id>` redirects there. `Review with the agent`: the brief reads `Adds NOTES.md` and two findings show. Add one, dismiss the other. `Request changes on …`, type what to change, `Send`: the page returns to `/tasks` and `GET /state` on the control server lists the review under `submitted` as `REQUEST_CHANGES` with the added finding as its comment.
- **Open in editor.** Launch with `--local-sandbox` too, so the demo agent's SSH target has a port. The arrow button beside `Runs in …` on the thread page opens `code-open-editor` on Cursor with host `tiny-agents-sandbox` and the `~/.ssh/config` entry. Pick Zed, type a plain host: the entry goes and Copy link gives `zed://ssh/<host>/<worktree>`. Open in Zed, then a fresh tab: the dialog reopens on Zed with that host. Headless Chromium stops taking input in the tab that tried the `zed://` link, so check in a new tab. Proof: `ta-verify drive $S/journeys/code-open-editor.mjs` → `sandbox-config`, `zed`.
- **Threads everywhere.** `ta-verify up --demo-agent --fake-github` (the fake also offers `acme/api`, so two projects can exist): Home's `Needs you` lists the thread that asks you (`asks you`); a row opens `/code/t/<id>` with no thread sidebar, and the sidebar's `Home` link returns (the desktop thread page has no `Back to Home` of its own). The account menu has no `Code`. On an iPhone the chat drawer opens, and the project chat's `Open menu` opens that drawer, as in a bot chat. `TA_VERIFY_SHOTS=<dir>` also saves screenshots there. Proof: `ta-verify drive $S/journeys/code-threads.mjs` → `desktop-chat`, `desktop-thread`.
- **Project chat panel.** `ta-verify up --demo-agent --fake-github`: `/code/p/<id>` opens the project's bot chat at `/chats/<botId>` (Chat sidebar, panel closed); `Threads` shows the `Project panel` region beside the chat with the project's threads grouped by state; `Search threads` narrows it; a row opens the thread in the panel (`?thread=<id>`) with `code-transcript`, `project-panel-pr` and a steer composer; `Back to threads` and the `Context` tab (Instructions). On an iPhone the panel is hidden until `Threads` is tapped, then fills the screen. `TA_VERIFY_BEFORE=1` takes only the plain chat shots. Proof: `ta-verify drive $S/journeys/code-project-panel.mjs` → `project-chat`, `panel-threads`, `panel-thread`, `panel-context`.
- **Phone.** On an iPhone (touch) the thread page shows no key hints; a long branch line stays on screen; the `Code views` tabs fit on one line. Proof: `ta-verify drive $S/journeys/code-phone.mjs` → `thread`, `views`.
- **Proof.** `ta-verify drive $S/journeys/code.mjs` → `thread`, `steer-and-queue`, `stopped`, `changes`, `review`.
