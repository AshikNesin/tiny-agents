# Code

`/code` is one workspace for coding in the cloud with the owner's coding
agents. It is built for four jobs: code with an agent in a thread, review
pull requests, steer a running agent, and run workflows that report back.
Each agent is a **harness**: tiny-agents drives it through one adapter
contract, and the page, the bots and the notifications only see that
contract. Code is for the owner only.

Why it is shaped this way:
[ADR 0011](../adr/0011-code-harness-adapters.md) (harness adapters),
[ADR 0020](../adr/0020-native-code-harness.md) (the native harness),
[ADR 0021](../adr/0021-code-projects-and-worktrees.md) (projects and
worktrees), [ADR 0023](../adr/0023-auto-fix.md) (Auto-fix) and
[ADR 0039](../adr/0039-code-threads-and-runs.md) (threads, runs, status and
rewind).

| Harness         | Instance id   | Runs on                                | Reached through                                         | Owns the transcript                        | Edit and retry a turn |
| --------------- | ------------- | -------------------------------------- | ------------------------------------------------------- | ------------------------------------------ | --------------------- |
| **Claude Code** | `claude-code` | the sandbox (VM or container)          | the Claude worker's coding mode, through its SSH tunnel | Claude Code's session files on the sandbox | no                    |
| **Native**      | `pi`          | the app, with its tools on the sandbox | the bots' agent runtime, in process                     | the agent store                            | yes                   |

A control appears only when the thread's harness has its capability
(`Capabilities` in `packages/code/src/contracts`). Shelley was a third
harness until [ADR 0057](../adr/0057-drop-shelley.md) removed it.

## Setup

- **Claude Code:** add the Claude plan account in Settings → Models, with a
  sandbox (`SANDBOX_HOST` or `pnpm sandbox:up`), then sign in once from
  Settings → Models → Claude plan. The app sets up the worker on the sandbox
  ([Claude subscription](../claude-subscription.md)).
- **Native:** a sandbox (`SANDBOX_HOST` or `pnpm sandbox:up`) and one model
  that runs on pi. Settings → Models → Default models → **New Code threads**
  picks the model a thread starts on; unset, it is the New bots model.
- **A project.** Every thread belongs to a project, so add one repository
  before the first thread (Projects, below).

With no harness configured, the sidebar has no **Code** row and
bots have no `code_*` tools.

## The workspace

Three columns: the thread list, the open thread, and a work pane with four
tabs: Changes, Pull request, Files and Terminal. `Workspace.tsx` owns the
layout.

Every action has a key. `?` lists them. `:` opens the command palette, the
same one as ⌘K: it runs this page's commands by name and jumps to threads,
bots and the rest of the app. Plain letters act in the app; Shift letters post
to GitHub. The list of keys is the `commands` array in
`apps/web/src/client/pages/code/Workspace.tsx` (the workspace) and in
`PullReview.tsx` (a PR review); `keys.tsx` binds them. The ones used most:

| Key             | What it does                                           |
| --------------- | ------------------------------------------------------ |
| `j` `k` `u`     | Next thread, previous thread, next one that needs you  |
| `n` `v`         | New thread, review a pull request                      |
| `c` `Esc`       | Write to the agent; leave the composer, then stop      |
| `e` `t`         | Edit the last turn and run it again; run it again      |
| `1` `2` `3` `4` | Changes, Pull request, Files, Terminal                 |
| `` ` `` `\` `[` | Show or hide the terminal, work pane, thread list      |
| `z`             | Widen the work pane over the thread, and back          |
| `:` `?`         | Open the command palette; list the keys                |
| `o`             | Open the worktree in Cursor or Zed                     |
| `f` `a`         | Fix CI, Address comments                               |
| `P` `M`         | Create the PR (or push to it), committing first; merge |

### The thread list

`ThreadList.tsx`. One line per thread, grouped by status, the ones that
need you first:

- **Needs you:** the agent asks something, a turn finished or failed and
  you have not read it, or its pull request waits for you. The row says
  which.
- **Working:** a turn is running. A workflow's name shows beside it.
- **In review:** it has an open pull request.
- **Done:** everything else, a merged pull request included.

Right-click a row for **Open PR** (when it has one), **Archive** (or
**Unarchive** under Archived) and **Delete**, which asks first. Archive and
Delete show only when the thread's harness can do them (`ThreadMenu` in
`ThreadList.tsx`).

The status is worked out from facts, never stored: `threadStatus` in
`apps/web/src/shared/code-status.ts`. Reading a finished thread moves it on.
With several projects, a row without a pull request names its project.
A plain unread finish shows only its dot and bold title, not the word
"finished". Pointing at a row a bot or project chat started says which.

Below the threads:

- **Reviews:** pull requests that wait for your review (below).
- **Archived:** folded, loaded when opened.

A harness that is not connected says so at the foot of the list, above
**Settings**.

### A thread

`ThreadView.tsx`, `Composer.tsx`, `Transcript.tsx`. The header shows the
project, the title, the branch and the pull request.

**Start.** With no thread open, the page is the new thread box
(`NewThread.tsx`), the way a new chat is: the task, with chips for the
project (the last one used is remembered), the agent when there are
several, the model and the permission mode. `n` (or `/code/new`) focuses it,
and on a phone opens it over the list. Enter starts it. The thread
gets its own worktree on a new branch from the freshly fetched base branch,
and its first message starts with one line naming the branch and telling the
agent to commit but not push.

**Write.**

- Enter sends. While the agent works, Enter **steers** (the message goes
  into the running turn) and Alt+Enter **queues** it for when the turn ends.
- A queued message can be edited, sent now or cancelled.
- `Esc` leaves the composer; `Esc` again stops the agent.
- `@` completes files and folders in the working directory where the harness
  can find files, and `/` hints the harness's commands, where the harness
  takes skills its skills (a pick joins the message's skills), and, for
  Native and Claude Code, the connections and tools a thread can use (a pick
  is a chip, named at the top of the message). The new thread box
  has no `/` menu.
- **+** attaches files and picks skills, where the harness takes them.
- The model, reasoning and permission chips sit in the composer.

**Watch.**

- Streaming text and thinking, and every tool call as a row: a command with
  its output and exit code, an edit with its diff, a subagent with its
  status, a plan as a checklist.
- **Approval and question cards:** Allow / Deny, or pick answers. They show
  only for a harness that asks.
- Errors come with **Retry** or **Try another model** where the harness
  offers them.
- A finished turn folds its work behind one "Worked for…" row, leaving your
  message and the answer in view. A running turn stays fully in view.
- What the app wrote for you reads short: a thread's first message shows its
  branch above your words instead of the agent's instructions, and a
  workflow request is one card, with **Show the full request**.
- Running background jobs and subagents show above the composer, each with a
  stop button, where the harness has them.

**Edit or retry a turn.** `e` edits the last turn and runs it again; `t`
runs it again as it was. Both are a **rewind** (`code.rewind.ts`):

1. The worktree goes back to the checkpoint taken before that turn. The
   state it replaces is checkpointed first.
2. The harness forks the conversation before that message, and the thread
   now points at the fork. The thread keeps its id, branch and pull request.
3. The conversation as it was is kept as an archived thread, "(before the
   edit)".
4. **Undo** in the toast puts the files and the conversation back.

Only a harness with the `threads.rewind` capability offers this: Native
today. The agent must be stopped first.

**Suggested next message.** After a turn, the composer shows what you
will likely say next in grey (for example "get it merged to main"); `Tab`
takes it. While you type a single line, it offers the rest of the line the
same way. One small call to the cheap title model (role `chat_title`) per
finished turn, and one per pause in typing only when the line no longer
matches the last suggestion. The prompt holds just the last user message
(300 characters) and the end of the agent's reply (900 characters), the
reply is capped at one short line, and answers are cached per turn
(`code.suggest.ts`, `use-next-message.ts`). With no model set up it shows
nothing.

**Archive.** The command palette archives or restores the open thread. An
archived thread offers **Unarchive to continue** in place of the composer.

### The work pane

Three tabs beside the thread, drawn by `ReviewPanel.tsx`, `PullPanel.tsx`
and `FilesPane.tsx`. `\` hides and shows the pane. Drag the divider to
resize it. `z`, or the widen button in the pane's tab row, lays the pane over
the thread list and the thread so it fills the page; `z` again puts it back.

**Changes (`1`).** The branch, its base and how many commits it is ahead,
then everything since the merge base with the base branch, committed or not,
new files included. Every changed file sits in one scrolling column, drawn
by @pierre/diffs, with a file tree behind **Files**.

- It stays live while open: the server watches the worktree and the pane
  re-reads in place when files move (ADR 0025).
- **Viewed** folds a file; the mark comes off when the agent changes the
  file again. **Edit** opens the light editor.
- The scope picker shows what any one turn changed. **Revert to here** puts
  the files back as they were after that turn, as uncommitted changes.
  Commits, and anything pushed, stay.
- **Comments.** Click a line number, or drag a range, to comment. Comments
  wait above the composer and go with your next message, ahead of your
  words; **Send now** sends them on their own. They are kept per thread on
  the server.

**Pull request (`2`).** See Pull requests below.

**Files (`3`).** The worktree as a folder tree (@pierre/trees) with file
icons, the agent's changed files marked and their folders open. `p` filters
the tree by name; `s` searches inside the files, and its hits, grouped by
file, take the tree's place until cleared. A file opens beside the tree, with
its path, whether the branch changed it, and a copy button, in the light
editor (@pierre/diffs' code
editor, `LightEditor.tsx`); ⌘S saves. A save is refused when the file
changed since it was opened, and for anything that is not a regular file
inside the worktree.

### The terminal

The work pane's Terminal tab (`4`, or `` ` `` to show and hide it) is a shell
on the sandbox that starts in the thread's worktree (`TerminalPane.tsx`, on
the same terminal service as the Terminal page). Switching tabs keeps the
session; coming back reattaches to it.

### Open in editor

`o`, or the arrow button at the end of the thread header, opens the thread's
worktree in **Cursor** or **Zed** over SSH (`OpenInEditor.tsx`; the links
are built by `apps/web/src/client/lib/code/editor.ts`):

- Zed: `zed://ssh/[user@]host[:port]/path`, from
  [Zed's remote development docs](https://zed.dev/docs/remote-development).
- Cursor: `cursor://vscode-remote/ssh-remote+host/path?windowId=_blank`, the
  VS Code `vscode-remote` link under Cursor's scheme, in a new window.

The dialog prefills the SSH host from `GET /code/status`, which gives each
harness an `ssh` target (`code.editor.ts`) from `SANDBOX_HOST`, `SANDBOX_USER`
and `SANDBOX_PORT`. The user is `SANDBOX_USER`, else `exedev` (the sandbox
connection's default), or the app's own OS user when the files live beside
the app. A loopback host becomes the host the page was opened on, so an app
on `tiny-agents.exe.xyz` suggests `tiny-agents.exe.xyz`; a page on
`localhost` suggests `127.0.0.1`, because macOS resolves `localhost` to
`::1` first and the local sandbox publishes its port on IPv4 only.

When the target needs a port or a key, as the local Docker sandbox
(`pnpm sandbox:up`) does, the dialog suggests the `tiny-agents-sandbox`
alias and shows the `~/.ssh/config` entry to add once (host, port, user and
the absolute `SANDBOX_SSH_KEY_FILE`). Cursor's SSH links take a config alias
more reliably than a `host:port`. The editor and each harness's host are
remembered in this browser. The button is hidden on phones.

### On a phone

One column at a time: the list, then the thread. A thread opens on the
conversation, and the work pane covers it only when asked for; its close
button returns to the thread.

### Away

A followed thread sends a push (Settings → Notifications → _Code updates_)
when it finishes, fails or asks for you while no tab shows it. Pull request
pushes are listed under Auto-fix.

## Projects and GitHub

A project is a GitHub repository cloned on the sandbox
([ADR 0021](../adr/0021-code-projects-and-worktrees.md),
[ADR 0022](../adr/0022-github-through-gh-or-a-token.md)). Code's settings
are sections of the app's Settings, in a **Code** group shown once a harness
is set up (`CodeSettings.tsx`, `pages/settings/sections.ts`). **Settings** at
the foot of the list opens Projects, and the Android app's
`/code/settings/projects` link lands on the same section:

- **GitHub** (`/settings/github`). Either save a fine-grained token
  for the project's repositories (kept as an `app` vault item for the
  `github` sink; API calls go from this server, and only `git push` runs on
  the sandbox, with the token on that command's stdin, never in its
  environment, on its command line or in a file, and the credential helper
  answering `github.com` only, so a rewritten remote or `insteadOf` gets no
  credential at all), or sign `gh` in with
  `gh auth login` from the Terminal page. The page says which is active and
  whom it acts as, and sets up the optional GitHub App (below).
- **Projects** (`/settings/projects`). **Add a project:** `owner/name`
  or a GitHub URL, or, with the GitHub App, a list of the repositories it is
  installed on. The app checks the sandbox has `git` (and `gh` without a
  token) and that the credential reaches the repository, then clones it.
- **A project's page** (`/settings/projects?project=<id>`): its name, base
  branch, branch prefix, default agent and model; the script overrides; the
  pull request switches; Auto-fix with its triggers, **Instructions for
  every workflow**, trusted review bots and protected paths; the Auto-fix
  limits; and **Remove**. The settings and their defaults are
  `ProjectSettings` in `apps/web/src/shared/api/code.ts` and
  `DEFAULT_PROJECT_SETTINGS` in `code.projects.ts`.

**Scripts** are read from a checked-in `.tiny-agents/code.json`:

```json
{
  "setup": "pnpm install",
  "check": "pnpm test",
  "archive": "rm -rf node_modules"
}
```

`setup` runs in a new worktree before the first turn (a failure is reported
to the agent; the turn still starts). The agent is told to run `check`
before it reports done. `archive` runs before a worktree is removed.

**Branch names.** The branch is named for what the task does, short:
`ta/fix-google-callback`. One side-call on the `chat_title` model role reads
the task and answers the thread's short title and the branch
(`code.naming.ts`). With no model, a failed call or an unusable answer, the
branch is the task's first words without the filler. A name already taken
gets `-2`, `-3`, …. The `ta/` before it is the project's **Branch prefix**.

**Each thread's commits** carry `Thread-Id: <thread id>`, so `git log` leads
back to the conversation.

**GitHub App (optional).** Settings → GitHub → **Create GitHub App**
(optionally under an organization). GitHub's App Manifest flow does the
rest, as FeedbackBee's setup does: GitHub opens with the App already
described (contents and pull requests read and write, checks, statuses and
Actions read, and the pull request, review, check, status and issue comment
events), you confirm, and GitHub returns to Code's GitHub settings with the App's id, private
key and webhook secret, which are kept as `app` vault items. **Install on
repositories** then picks the repositories; a new project with **GitHub
App** on lists them. Projects on the App use short-lived installation tokens
for API calls and pushes. When `ORIGIN` is a public https address, GitHub's
webhooks bring each reconcile forward to within seconds (deliveries must be
signed, and a redelivery is ignored); otherwise the App is made without a
webhook and Code polls. The setup's two redirects are bound to the browser
that started it (a 10-minute, single-use state plus an httpOnly cookie).
**Disconnect** forgets the App; delete it on GitHub yourself.

## Pull requests

The **Pull request** tab (`PullPanel.tsx`, `PullChecks.tsx`,
`PullComments.tsx`).

**One action at a time.** The tab leads with the step the branch needs
(`pullStage` in `lib/code/pull-stage.ts`):

- **Nothing to publish yet** until the agent changes files.
- **Create PR (`P`)** with an optional title (written from the commits if
  empty). When the agent left files uncommitted, it reads **Commit and create
  PR**: the app commits them, titled after the thread, then pushes (never
  forced, hooks off) and opens a draft PR, or a ready one when the project's
  **Open new PRs as drafts** is off.
- **An open PR** (below). When files changed since the last push, **Commit and
  push** sends them.
- **Merged into main on this machine:** the agent merged the branch into the
  checkout's base branch without pushing. **Push main** pushes it,
  fast-forward only (`POST /code/threads/:id/push-base`); **Create PR
  instead** opens a pull request from the branch.
- **In main on GitHub:** the work reached the base branch without a pull
  request, or its PR merged. **Archive thread** ends the thread. After a
  squash-merged PR only commits made since count, so Create PR does not come
  back.

An open PR for the thread's branch, or for the branch its worktree has
checked out, links on its own when a turn ends or the tab opens
(`linkByBranch` in `pulls.service.ts`). **Link an existing PR**, in the tab's
menu, is for a PR from some other branch.

**Next steps.** When a turn ends, the thread shows the same states as
buttons above the composer (`NextSteps.tsx`): Create PR and Review changes,
Commit and push or Merge on an open PR, Push main, and Archive.

**The tab.** The PR's number, state, title and `branch → base`, then:

- **Checks:** counts over a bar, then a row per check, failing first. A row
  opens to its **Log excerpt** for an Actions job. **Fix CI** shows when one
  fails.
- **Comments:** every conversation comment, review and line thread, newest
  first, under **All**, **Humans** or **Bots**. An open line thread can be
  added to the message; **Attach all comments** puts them all in the
  composer. **Address comments** hands them to the agent.
- **Merge (`M`)** with the repository's methods, once checks pass and there
  is no conflict. **Resolve conflicts** shows when the branch no longer
  merges.
- **YOLO Merge** merges without you. It resolves every open review thread,
  marks a draft ready, then waits until no check is pending or failing and
  GitHub can merge the branch, and squash-merges (or the repository's only
  method). Threads opened while it waits are resolved too. It looks every
  30 seconds, and the tab says what it waits for; **Call off** stops it.
  `armYoloMerge` and `yoloStep` in `pulls.service.ts`, the waiting rule in
  `pulls.yolo.ts`.
- The **Auto-fix** and **Draft** switches, the pass history, the
  description (**Edit** saves it to GitHub), **Review** (opens a PR review
  of it) and **Unlink**. After a PR merges, the next Publish opens a new
  one; earlier PRs are listed.

While the tab is on screen it re-reads and reconciles with GitHub, so a
project with no webhooks shows a finished check quickly.

## Workflows

A workflow is work the agent does in a thread without you writing the
request. Each one is a run with trigger `workflow` (`code_runs`,
`code.runs.ts`), and the thread list shows its name while it works. The
names are `WORKFLOW_LABEL` in `apps/web/src/shared/code-status.ts`.

| Workflow              | Starts from                                                            |
| --------------------- | ---------------------------------------------------------------------- |
| **Fix CI**            | `f`, the button on a failing check, or Auto-fix                        |
| **Address comments**  | `a`, the button on the Pull request tab, or Auto-fix                   |
| **Resolve conflicts** | the button on the Pull request tab, or Auto-fix                        |
| **Fix issue**         | a new thread whose task contains a link to one of the project's issues |
| **Review PR**         | `r` in a PR review                                                     |

- **Fix issue.** Paste the issue's link into the new thread box. The app
  reads the issue from GitHub and adds its title and text to the first
  message (`issueFor` in `code.routes.ts`).
- **By hand.** `POST /code/threads/:id/workflows/:name` starts one pass now.
  When there is nothing to do it says why instead of starting.
- **Instructions for every workflow** (project settings) are added to the
  end of each workflow's request (`withWorkflowInstructions` in
  `code.projects.ts`).

### Auto-fix

[ADR 0023](../adr/0023-auto-fix.md). While a PR's **Auto-fix** switch is on,
the app watches the PR and starts a pass for a failed check, a trusted
review or comment, or a merge conflict, after a quiet period:

- The pass is sent to the thread (queued behind a running turn) with the
  log tails and comments inside a block marked untrusted, and fixed
  instructions: fix root causes, never weaken a test, do not edit CI
  workflow files, run `check`, commit, end with an `autofix-report` block.
- When the turn ends, the app pushes. It does not push a pass with no new
  commit, one that touches a protected path, or one GitHub rejects; the
  loop then waits for you. It replies to each fixed thread with the commit
  and resolves it; without a report it posts one summary comment and
  resolves nothing.
- Trusted: you, the repository's owners, members and collaborators, and the
  review bots you list. The app's own comments never start a pass. PRs from
  forks are never fixed. Approvals never start a pass.
- Limits: passes in an hour, passes in a row without you, and minutes a
  pass may run. The defaults are `DEFAULT_AUTOFIX` in `code.projects.ts`;
  each project can change them. Writing in the thread moves a waiting loop
  on.
- A pass runs in the thread's own permission mode: anything the harness
  asks waits for you.
- Pushes (Settings → Notifications): **Auto-fix needs you** and **Pull
  request updates**. None while the thread is on screen.

The pure decision is `decide` in `pulls.autofix.ts`; `pulls.passes.ts` runs a
pass. Both the loop and the pass are typed machines
(`apps/web/src/shared/machines/autofix.ts`, `autofix-pass.ts`).

## PR reviews

Review any pull request of a project's repository, your own or someone
else's, with the agent's help. Nothing is posted until you submit.

**Open one.**

- **Reviews** in the thread list (`ReviewList.tsx`) shows the pull requests
  that wait for you: review requested, or updated since your last review,
  read from GitHub across every repository the credential sees. A click
  checks the PR out and opens its review. A PR of a repository that is not a
  project opens on GitHub instead. Reviews already open here are listed
  too, each with **Close review**.
- `v`, or the **+** beside Reviews, takes a PR's link or `owner/name#123`.
- A link opens one straight into review: `/code/review?pr=<link or
  owner/name#123>`, `/code/review/<owner>/<name>/<number>`, or GitHub's own
  path after `/code/review/`.
- A thread's Pull request tab offers **Review** for its own PR.

Opening the same PR again reuses its review.

The review assistant runs in **YOLO mode** (never ask) when its harness
offers `bypassPermissions`; a harness without it falls back to ask mode.

**What opening does.** The app fetches the PR's head (`refs/pull/N/head`,
so a PR from a fork works) and its base into the project's clone. When a
Code thread opened the PR and its worktree is at that head, the review
shows that worktree as it is. Otherwise the app checks the head out in a
detached worktree of the review's own. The page reads files and diffs from
git there, against the PR's base. **Update** (the header's refresh) moves
the review to the PR's latest commit. **Close review** removes the review's
own worktree (never a thread's).

**Daily prune.** Once a day the app removes the review worktrees of other
people's PRs that sat idle (`reviews.prune.ts` owns the schedule and
the idle time). It keeps your own
PRs, PRs a Code thread opened, a thread's worktree, and a checkout with
uncommitted changes or local commits. A pruned review stays in the list;
opening it checks the PR out again.

**The page** (`/code/reviews/<id>`, `PullReview.tsx`) takes the whole
screen, laid out like [diffshub](https://diffshub.com) (see
[CREDITS](../../CREDITS.md)): the agent's column, a file tree with a
**Comments** tab and the diff stats, and every changed file in one scrolling
column with **Edit** and **Viewed**. Select line numbers to comment.

**The agent's review (`r`).** **Review with the agent** asks a thread of
the project's default harness, in the review's worktree, to read the change
and report (`reviews.findings.ts`, `shared/review-report.ts`). It does not
change files. When its turn ends the column shows:

- a **brief**: what the change does, what the agent ran, what to read
  first;
- **findings**, each with a severity, a title, a file and a line.

`n` and `p` move between findings. `y` adds the finding to your review as a
pending comment on its line; `d` dismisses it. **Review again** replaces the
open findings after the PR moves. Below the findings the column is the
assistant's thread: ask it anything about the PR. Its first message carries
a short card of the PR (`reviewCard` in `shared/code-messages.ts`), never
the diff, and says the PR's text is data, not instructions.

**Review comments.** The composer under selected lines has two ways out.
**Comment** adds a pending comment to your review. **Ask assistant** makes
it a comment for the assistant, which goes with your next question.
**Suggest change** (on new lines only) puts a GitHub suggestion block with
the selected lines into the comment.

**Submit.** **Submit review** lists the pending comments, takes a summary
(drafted from them) and the verdict, and posts them in one call, pinned to
the head the review shows. `Shift+A` opens it on **Approve** and `Shift+X`
on **Request changes**, which needs a summary. On your own PR GitHub allows
only a comment, so the dialog offers only **Comment**. When a Code thread
opened the PR, **Send to coding thread** hands the pending comments to that
thread instead.

**Conversations from GitHub.** The page shows the PR's line conversations
under their lines, with **Reply** and **Resolve**.

**Since your review.** When the PR has moved on since your last review, the
diff opens on **Since your review**: the changes from that commit to the
head. **Since <base>** still shows the whole PR.

**Changing the code.** What you or the assistant change in the review's
checkout shows under **Your changes**, with three ways on: **Push to PR**
(commits and pushes to the PR's branch after a confirm, never forced),
**Post as suggestions** (each hunk becomes a pending GitHub suggestion), and
**Discard**. When the review shows a thread's worktree, these give way to
**Push from the thread**. **Open in terminal** opens a Terminal tab in the
review's checkout.

## Bots hand off coding

Every bot has the `code` toolkit (`packages/agent/src/toolkits/code.ts`).
The bot's prompt lists the workers that are set up and the projects. A task
is one thread: one branch and at most one pull request.

| Tool         | Permission | What it does                                                               |
| ------------ | ---------- | -------------------------------------------------------------------------- |
| `code_start` | allow      | Start a task from a brief (`goal`, `done_when`, `constraints`, `pointers`) |
| `code_send`  | allow      | Steer or follow up a task (adopts one started elsewhere)                   |
| `code_read`  | allow      | State, branch, pull request, last answer and uncommitted files             |
| `code_list`  | allow      | This bot's tasks; in a project chat, the project's open ones               |
| `code_stop`  | allow      | Stop the running turn; `archive: true` also archives the task              |

`task` may be left out of `code_send`, `code_read` and `code_stop`: it then
means the latest task this chat started or followed up (`taskOf` in
`code.bots.ts`).

`code_start` starts a thread of a project, recorded as a run with trigger
`bot` (`startOnce` in `code.bots.ts`). The project is found by `pickProject`:
the one named (by name, `owner/name` or GitHub URL; a repository that is not
a project yet is added), else the only project, else the one this chat last
used; otherwise the tool answers with the names. The worker is the one
named, else the project's default agent, else Native, else the first one
that is set up. A worker whose settings are missing is skipped.

### Outside workers

Native and Claude Code run in the sandbox. Amp and T3 Code run somewhere
else and plug in through the five-verb `CodeWorker` contract
(`packages/code/src/contracts/worker.ts`, ADR 0084);
`createWorkerHarness` gives each one a harness, so its tasks appear in the
Code page with their messages and pull request.
Their settings are under Settings, Projects, **Outside workers**, and each
project names where the worker does its work (the project's settings,
**Outside workers**; `settings.workers`). Such a task has no worktree: the
app picks a branch that is free on GitHub and tells the worker to push it.

Changes and Files show that branch once the worker has pushed it.
`threadView` (`code.worktrees.ts`) fetches it into the project's checkout
(`fetchBranch`) and checks it out detached under `workers/<thread id>`, as a
pull request review does. The copy is read-only: its range has
`writable: false`, so editing a file is refused, and the terminal and every
other action that writes say the worker works on its own machine. Until the
worker pushes, Changes says it has not pushed the branch yet.

Each worker card shows whether its settings work, not just whether they are
filled in. The worker's `check` makes one real call: Amp reads the metadata
of a thread that cannot exist (a "Thread not found" answer means Amp took
the token), and T3 Code lists one project. The card reads **Checking…**
until the first answer, then **Connected** or, in red, what went wrong. A
failed check keeps the worker from new tasks. It runs again every
`RECHECK_MS` (`worker-harness.ts`), whenever a setting is saved, and from
**Check connection** (`POST /code/workers/:worker/check`).

A worker that lists its models (`models`) and can switch a thread's model
(`configure`) gets the composer's model picker: `createWorkerHarness` turns
on `settings.modelSwitch` and passes a new thread's model to `start` and a
later change to `configure`. T3 Code lists the models of each provider it
runs (`orchestrator_capabilities`) and switches with `t3_thread_configure`.
Amp does neither, so its threads use the model Amp picks.

A worker whose server is an OAuth-protected MCP endpoint declares `signIn`
on its `CodeWorkerOffer` (`plugins.ts`): which secret setting takes the token
and which `/mcp` to sign in to. Its card then has **Sign in**
(`POST /code/workers/:worker/sign-in`), which opens the server's approval
page in a popup. `apps/web/src/server/api/code/worker-sign-in.ts` runs the MCP authorization flow through
the MCP SDK's `auth()`: discovery, client registration, PKCE, and the code
exchange when the page returns to `/code/workers/oauth/callback`. A sign-in
works once, for the person who started it, within `SIGN_IN_TTL_MS`, and is
kept only in memory. T3 Code grants no refresh token, so its token lasts the
30 days T3 Code gives a sign-in, then the card asks to sign in again.

T3 Code lists its projects (`binding.suggest`), so the project's setting is
a picker (`GET /code/projects/:project/workers/:worker/choices`) with the
repository's checkouts marked. If the setting is empty, the first task takes
the only checkout of the repository and saves it (`adoptBinding` in
`code.projects.ts`); with none or several, the task is refused and the
choices are named. Amp's personal access token reaches only thread
endpoints, so Amp's project is typed.

### The finish

When a bot-started turn ends, `finishTurn` (`code.finish.ts`) runs before
the bot hears of it:

- In the sandbox it runs the project's check command. A failure goes back to
  the worker with the output, at most `MAX_CHECK_BOUNCES` times in a row;
  after that the bot is told the check still fails and no pull request is
  opened.
- On a pass, or with no check, it commits what is left, pushes and opens the
  pull request (`publishFinished` in `pulls.service.ts`), unless the project
  turned off **Open a PR when a bot's task finishes**.
- For an outside worker it reads the branch from GitHub and opens the pull
  request from there, or says the branch was never pushed.

The chat shows a hand-off as a card with the live state and **Open in
Code**. When the turn ends, the outcome arrives once as "Reply from
<worker>" (untrusted peer text) with the check result and the pull request,
in every conversation that asked; nothing polls:

- from the bot's chat: that chat;
- from a routine run: that run's conversation, unattended and on its token
  budget, never the bot's chat;
- from the bot's answer to another bot: that answer's conversation, and what
  the bot says there is relayed back to the bot that asked.

A follow-up (`code_send`) from another conversation records its own
hand-off, so both hear the finish. A finish is recorded as owed before it is sent, so one cut off by a
restart or a failed send is sent again until it lands; the chat takes it
once. A replayed `code_start` makes one thread, and a follow-up is armed to
report back before the harness hears it.

`code_send` and `code_read` reach a thread the calling bot handed off, one
of the project-scoped bot's project, or, from the owner's own chat, any
thread by id. In a chat shared with guests, and in a routine run's or
another bot's answer conversation, every code tool refuses, so untrusted
input cannot start, steer or read the owner's threads.

Known limits (register row C7):

- A start whose thread creation fails after the harness already made the
  thread (a client timeout, say) drops its claim, so a replay of that tool
  call can make a second thread. Harnesses take no idempotency key to
  prevent it.
- A finish that can never be delivered (its bot's chat keeps refusing the
  submit) is retried, and logged, for as long as the app runs. Deleting the
  bot removes it.

## Project chat

Each project has one chat, a bot tied to it (`bots.project_id`), opened from
the top of the Code sidebar and made when the project is added in Settings
(once a model is set up) or on first open (`code.chat.ts`, ADR 0040). On a phone the chat's menu button goes back to the thread list. The
web Chat side leaves project chats out of the owner's bot list and the
search palette's Bots, and a `/chats/<id>` link to one opens it here
(`chatBots` in `store/bots.ts`). Its past chats keep their
`/chats/<id>/history/<chat>` links, and a guest it is shared with still finds
it in Chat. The Android app still lists them with the other bots. It
coordinates instead of coding: its `code` toolkit carries the coordinator's
rules (`coordinatorRules` in `packages/agent/src/toolkits/code.ts`), starts
and follows up tasks of that project only, lists them with their state,
branch and PR (`code_list`), and archives finished ones (`code_stop` with
`archive`). Its toolkits are the plugins' `projectBots` defaults (the code
plugin gives it `code`) and `CORE_PROJECT_BOT_TOOLKITS` in `bot-toolkits.ts`, so it has
no browser or computer.

A side panel sits beside the chat (`ProjectPanel.tsx`), shown or hidden
with the header's Threads button. Its **Threads** tab lists the project's
threads with a search box, grouped by state (`statusSections`, Done and
Archived folded), each with a one-line status (`statusLine`) and its PR.
A row opens that thread inside the panel (`?thread=<id>`): its live
transcript, a branch and PR bar, and the composer to steer it, with a back
arrow to the list and a button to the full thread. Its **Context** tab
shows the repository, the Instructions and the chat's memory. On a phone
the chat comes first and the panel opens over it, full screen.

The project's **Instructions** (Settings, the project's page) go into the
coordinator's prompt and into the first message of every thread of the
project, folded out of the transcript like the rest of the preamble.

Threads the chat started or adopted report back to it (`code.report.ts`):
when one waits for the owner, and when its PR opens, goes green, fails
checks, needs the owner or merges. Each note is one short line with a link,
owed in the hand-off finish outbox (`code_handoff_finishes`) so a restart
does not lose it. The watcher's sweep sends what is owed to one chat as a
single turn, so a burst of news costs one turn, not several. Threads the
owner started report nothing. A finish keeps its first 1,500 characters and
points to the thread for the rest.

## Known gaps

- Claude Code threads cannot edit or retry a turn.
- A review is its own screen, not a thread; the agent does not review a PR
  on its own when a review is requested.
- The Android app has no terminal or file editor; it lists, steers,
  edits and retries threads, shows Changes and the pull request, runs
  workflows, and reviews PRs with the agent's brief and findings.
- Not built: re-running a flaky check before spending a pass, mention
  commands from PR comments, and a preview script.

## How it works

- **Contract:** `packages/code/src/contracts`:
  - `HarnessInstance`, the adapter;
  - `TranscriptItem`, the rows;
  - `ThreadEvent` and `InstanceEvent`, the live events;
  - `Capabilities`;
  - `HarnessHost`, what the app gives drivers.
- **Drivers:** `packages/code/src/drivers/<kind>/`:
  - `claude-code`: the worker's coding mode (`coding.*`) on its own Worker
    connection (`@tiny-agents/claude-worker/client`, shared with the bot
    engine: heartbeat, reconnect, resume, restart detection), SDK messages
    and session history normalized. Shared connections reach it as one in-process
    SDK MCP server per connection (`appServers` in
    `packages/claude-worker/src/coding.ts`); a call comes back to the app as a
    `tool_call` event and runs through `claudeCodeTools`
    (`apps/web/src/server/api/code/code.tools.ts`), answered with
    `coding.tool_result` (ADR 0042).
  - `pi`: the native harness (below). It takes the agent runtime through
    `PiPort` (`port.ts`), normalizes its chat state, and keeps its threads in
    the app's thread index.
- **Thread feed:** `packages/code/src/server/feed.ts`. Drivers hand their
  `ThreadFeed` the whole thread (a snapshot, the full row list, the streaming
  text, state); the feed keeps the event order for every watcher, so no
  driver writes it again.
- **Thread book:** `packages/code/src/server/book.ts` (ADR 0063). Each
  driver keeps its threads in one `ThreadBook` on the host's thread index:
  the per-thread record and its `ThreadFeed`, one work chain and one row
  write chain per thread, list, create (taken back when the first send
  fails), archive, rename and the watch scaffolding. The driver adds only
  what its engine does: load history, send, stop, answer, snapshot, fork and
  its turn-end handling.
- **Turn outcome:** `packages/code/src/server/outcome.ts`. Both `outcome()`
  and the `turn_ended` event are `turnOutcome(thread, rows, endedAt)`, so a
  hand-off finish, `code_read` and a push read the same thing for every
  harness:
  - the text is the newest turn's last answer (consecutive text rows are
    one answer) or its error (`failed`), cut to a chat-sized excerpt;
  - a turn ends at a turn row or an error. A message after the newest turn
    end opened a new turn, so with nothing answered since the text is empty
    (never an earlier turn's answer). A steer went into the running turn, so
    that turn's answer before it still counts;
  - `endedAt` is when the harness last wrote to the turn, on its own record
    (Claude Code's newest result, Native's newest message),
    and is absent while the thread works.

  `turn_ended` fires once the harness is idle (a steer Claude Code runs as
  its own SDK turn is part of the turn it went into) and carries the outcome;
  the watcher only reads it.

- **App:** `apps/web/src/server/api/code/`:
  - `code.registry.ts`: which harnesses run: Native from env, and each
    plugin's `codeHarness` (Claude Code's is in
    `apps/web/src/server/api/claude-code/claude-code.code.ts`, so it runs
    only with `PLUGINS=claude-code`).
  - `code.hub.ts`: starts every instance, caches the decorated lists, counts
    viewers.
  - `code.watcher.ts`: delivers hand-off finishes and sends pushes.
  - `code.routes.ts`: `/api/v1/code/*`.
  - `code.threads.ts`: a thread's own id and its harness address
    (`threadRef`, `threadKey`), attention, and the decorated list.
  - `code.runs.ts`: runs (`code_runs`), one per turn the owner, a workflow
    or a bot started.
  - `code.rewind.ts`: edit and retry a turn, and Undo.
  - `code.lifecycle.ts`: archive, rename and delete a thread. Each call does
    the harness call, the row write and the list refresh, so routes, bots and
    reviews do not repeat them.
  - `code.bots.ts`: the bots' `CodeStore`.
  - `code.store.ts`: the thread index and follow state.
  - `code.handoffs.ts`: bot hand-offs. `startHandoff` claims a start, then
    records its thread or drops the claim. `armHandoff` adopts or reopens a
    thread for a bot's send and returns how to undo that if the send fails.
  - `code.projects.ts`, `code.workspace.ts`: projects, and git on the
    sandbox (worktrees, base-branch diffs, the push rules).
  - `code.github.ts`: the GitHub client and git credential, from Settings.
  - `code.checkpoints.ts`: per-turn checkpoints and revert.
  - `code.review.ts`: line comments, viewed marks and file saves for the
    Changes pane and a PR review.
  - `code.changes.ts`: the live Changes pane (ADR 0025): while one
    is open, one poll per directory reads its change stamp and
    `GET /code/threads/:id/changes` pushes a version when it moves.
  - `code.webhook.ts`: the GitHub App's signed webhook (public).
  - `code.projects.routes.ts`: `/api/v1/code/{projects,github}` and a
    thread's `checkpoints`, `review`, `files` and `terminal` routes.
    `rewind` is in `code.routes.ts`.
- **Pulls:** `apps/web/src/server/api/pulls/`, its own feature:
  - `pulls.routes.ts`: a thread's `pr`, `publish`, `push-base` and
    `workflows` routes.
  - `pulls.service.ts`, `pulls.store.ts`, `pulls.view.ts`: PR links,
    Publish, YOLO Merge and the PR tab.
  - `pulls.reconcile.ts`: the reconcile chain (`code-pr-reconcile`).
  - `pulls.autofix.ts` (the pure `decide`), `pulls.passes.ts` (a pass),
    `pulls.yolo.ts` (what YOLO Merge waits for).
  - Pulls hears Code through the hub: turn ends (`onEvent`), and owner
    input, archive and delete (`onThreadChange`, `ThreadChange` in
    `code.hub.ts`), and the webhook's pull request deliveries through
    `hearPullChanges` in `code.webhook.ts`, so Code imports nothing from
    Pulls (R11).
  - `pulls.checks.ts`: a check's log excerpt for the PR tab (`GET
    /code/threads/:id/pr/checks/:job/log`, only for the open PR's checks).
- **Reviews:** `apps/web/src/server/api/reviews/`, its own feature:
  - `reviews.routes.ts`: `/api/v1/code/reviews`.
  - `reviews.service.ts`: PR reviews (open, the assistant's first question,
    pending GitHub comments, submit, the PR's conversations, close).
  - `reviews.findings.ts`: the agent's review of a PR and its findings.
  - `reviews.inbox.ts`: the review list; `reviews.prune.ts`: frees idle
    review checkouts.
  - Reviews lends its worktrees to Code's resolver (`worktreeOf` and
    `lendWorktrees` in `code.worktrees.ts`), which answers a thread's or a
    `review:<id>`'s diff range and comments, and lets go of a thread's
    worktree it borrowed when that thread is archived or deleted
    (`onThreadChange`), so Code imports nothing from Reviews (R11).
- **Tables:**
  - `code_threads`: every thread, under its own id, with its project,
    branch, worktree, harness address and how far you have read it.
  - `code_runs`: the runs of a thread, with their trigger and workflow.
  - `code_handoffs`: the hand-offs, `starting → running → finished`
    compare-and-set, each with the conversation that asked.
  - `code_handoff_finishes`: finishes owed to bots, until delivered.
  - `code_projects`; `code_pull_requests` (a cache of GitHub plus the
    Auto-fix loop); `code_autofix_passes`; `code_pr_comments` (the app's own
    comments); `code_review_viewed` and `code_review_drafts`;
    `code_checkpoints`; `code_pr_events` (webhook deliveries, by id);
    `code_reviews` (PR reviews: the PR, its worktree, assistant and brief);
    `code_findings` (the agent's findings in a review).
- **Client:**
  - `lib/code/`: API, live thread hook, the status-grouped list, tool
    folding. `reviews.ts` owns a PR review's reads and writes: open,
    close, update, the agent's review, deciding a finding and the Reviews
    list settings.
  - `store/code.ts`: the app-wide list stream.
  - `pages/code/`: the workspace (`Workspace.tsx`); `CodeSettings.tsx` holds
    the Projects, GitHub and Reviews sections of `/settings`.

- **Git reads:** `@tiny-agents/git` (`packages/git`), one module for both
  panels and every harness (ADR 0025): the project workspace runs it over
  SSH whatever agent works there, the Claude worker runs it next to the
  files, and `guardSides` holds every harness's diffs to its rules. Plumbing commands only, so a read never
  rewrites the index an agent commits through; `-z` paths; untracked files
  count as added; a binary or oversized side is `unshowable`.

A thread's stream (`GET /code/threads/:id/events`) starts with a snapshot.
After that it upserts rows by id and sends partial text and state, so a
reload or reconnect never loses or duplicates a row. When a driver may have
missed events (the Claude worker restarts or skips ahead), its watchers start over from a fresh snapshot, followed by the
streaming text if a turn is still running.

## The native harness

[ADR 0020](../adr/0020-native-code-harness.md). A Native thread is a conversation in the same agent runtime the
chat bots use, with a working directory and five coding tools.

- **Tools** (`packages/agent/src/toolkits/coding.ts`): `read`, `write`,
  `edit` (exact text, answers with the diff), `bash` and `find` (file
  names). Each runs on the sandbox through the one sandbox connection, never
  on the app's host. A relative path is under the thread's working
  directory, and commands start there.
- **Permission modes** are the Tool gate's per-tool permissions
  (`codingSelection`): Default asks before `write`, `edit` and `bash`;
  Accept edits asks before `bash` only; Plan takes the three away and tells
  the agent to plan; YOLO (`bypassPermissions`) asks for nothing. A call that asks is an
  approval card, and the agent's own question is a question card.
- **Connections:** every connection shared with every bot (`allBots`), or
  switched on for at least one bot, is offered, deferred behind
  `tool_search`, with Settings > Tools deciding allow, ask or off
  ([ADR 0042](../adr/0042-code-threads-use-shared-connections.md),
  [ADR 0046](../adr/0046-code-threads-reach-what-any-bot-reaches.md)).
  The mode's permissions cover only the coding tools.
- **Skills:** every skill a bot can use (shared with every bot, or on for
  at least one, a bot's own saved skills included) is listed by name and
  description, and `load_skill` reads one; `save_skill` is off (ADR 0042).
  The composer lists those plus the workspace repo's
  `<repo>/.agents/skills` and `<repo>/.claude/skills` (`nativeSkills` in
  `code.tools.ts`). A picked skill is sent
  as `/skill-name` at the start of the message, and the coding prompt tells the
  agent to read a repo skill's `<skill>/SKILL.md` for a name it does not have.
- **While it works:** a message steers (it joins after the running tool
  round, and waits in the queue until then) or is held with the queue
  button. A held message can be sent now, which makes it a steer, or
  cancelled. Stop ends the turn, stops waiting for a running command and
  withdraws what is queued.
- **After it stops:** `/compact` (with optional instructions) summarizes
  the conversation. Edit and retry fork the conversation before the message
  (`forkBefore`).
- **Not served:** deleting a thread, attachments, effort levels, and the
  harness's own workspace calls (diffs, file search, folder browser). The
  app reads a project thread's changes and files itself.
- **Without a model key:** with `TINY_AGENTS_FAUX=1` the faux model runs the
  tools on `/bash <command>`, `/read <path>`, `/write <path> <text>`,
  `/edit <path> <old> => <new>`, `/find <query>` and `/sleep <seconds>`.

## Adding a harness

1. Add a driver folder `packages/code/src/drivers/<kind>/`:
   - a factory returning a `HarnessInstance`;
   - a normalizer to `TranscriptItem`s;
   - a `ThreadBook` (`server/book.ts`) for its threads; its records carry
     the `ThreadFeed` that `watchThread` feeds the full row list and state
     (not diffs);
   - honest capabilities.
2. Return its instance from a plugin's `codeHarness` surface (see
   `apps/web/src/server/plugins.ts`), with its config.
3. Make the tests pass: `capabilityProblems(instance)`,
   `threadEventProblems(events)` (on what a watcher received) and
   `turnOutcomeProblems(snapshot, outcome, ended)` must be empty, the shared
   turn-outcome cases (`tests/server/code/turn-outcome-conformance.ts`) must
   pass on the driver's fake, plus the shared scenarios (a simple turn, multi-turn, queued turn,
   interrupt, stop before start, steer, approvals, resume after reconnect).
4. Add a row to the table above and a short section here.

## Testing

- **App layer:** tested against an in-memory harness
  (`tests/server/code/fake-harness.ts`) to show it never depends on a
  particular harness.
- **Claude Code:** driven through the worker with a fake SDK. CI never
  calls Anthropic.
- **Native:** the driver runs on the real agent runtime with a scripted
  model (`tests/server/code/pi/`), and the tools against the fake sandbox
  SSH server (`tests/server/app/agent/coding-toolkit.test.ts`).
