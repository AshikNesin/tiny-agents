# Code

A bot hands coding work to one of two workers and reports what comes back:

- **T3 Code** ([T3 Code](https://github.com/pingdotgg/t3code)), a separate
  product on the owner's machine, the default. The owner's T3 Code
  orchestrator thread chooses the project, the branch, the pull request and
  the merge; tiny-agents only reads the pull requests it names.
- **The sandbox**, tiny-agents' own: for a small, contained change, when
  the owner asks for it, or when T3 Code cannot take the work. The bot does
  the work in its own conversation, and tiny-agents prepares the checkout,
  runs the repository's check, and commits, pushes and opens the pull
  request itself.

There is no Code page, diff viewer or rewind: a sandbox run ends in a pull
request.

## What ships

| Piece                                                     | Where                                                         |
| --------------------------------------------------------- | ------------------------------------------------------------- |
| The bots' `code_*` tools and the routing in the gate      | `packages/agent/src/toolkits/code.ts`                         |
| The request, reply and cancel text, and the result schema | `packages/t3code/src/index.ts`                                |
| The T3 Code MCP client                                    | `packages/t3code/src/mcp.ts`                                  |
| Settings, sign-in and the hand-off on the server          | `apps/web/src/core-plugins/t3code/`                           |
| The result shape any worker writes                        | `apps/web/src/shared/api/handoff-result.ts`                   |
| The GitHub check and its rules                            | `handoffs.verify.ts`, `handoffs.github.ts`                    |
| The sandbox worker and its shell                          | `apps/web/src/core-plugins/t3code/server/handoffs.sandbox.ts` |

## Setup

Settings → **Use from other apps** (`/settings/mcp`, under **T3 Code**) takes the server URL, an access
token or **Sign in**, and the id of the orchestrator thread. **Check
connection** says whether T3 Code answers.

The sign-in token is refreshed when T3 Code gives a refresh token. When it
gives none, **sign in again** shows under Needs you, with a notification,
before the token expires.

## Which worker

`code_start` takes `where`: `"t3"` (the default) or `"sandbox"`. The tool's
description tells the bot to pick the sandbox when the owner asks for it, or
for a small, contained change (one repository, a few files, a clear
`done_when`). The choice is made once, in the gate's plan, by
`CodeStore.route` (`handoffs.service.ts`):

- `where: "sandbox"` needs `repo` as `owner/name` and a sandbox; without
  either, the call fails with words the bot relays.
- `where: "t3"` checks T3 Code first. When it is not set up, signed out,
  unreachable or refusing work, and the call names a repository and a
  sandbox is set up, the work goes to the sandbox, and the card and the
  reply say "Ran in the sandbox: T3 Code was …".
- With neither, the request waits unsent until T3 Code answers (below).

A sandbox run asks the owner once, at `code_start`: "<bot> wants to code in
the sandbox on owner/repo: “goal”". Neither yolo nor auto-review answers it,
so a scheduled routine run is refused.

## The hand-off to T3 Code

A bot starts coding work with `code_start`: a brief and, when it knows one,
a repository as `owner/name`. The code tools are not cataloged, so the model
sees `code_start` beside `exec`. tiny-agents sends one queued message to the
orchestrator thread. The message opens with a marker that carries the
request's id, so the thread can tell requests apart. A follow-up
(`code_send`) sends one more queued message with its own marker. The bot
polls nothing: the result comes back on its own, and the hand-off card shows
the state. The markers and the message text live in
`packages/t3code/src/index.ts`.

The orchestrator answers through structured output: a status, a summary,
the T3 Code threads and pull requests it used (each with `merged` when it
says it merged it or set auto-merge), the checks it says it ran and, when
only the owner can decide, a question. The schema is
`ORCHESTRATOR_OUTPUT_SCHEMA` in the same file. A turn that ends without
output is still waiting: T3 Code lets a later turn submit the result.

## A sandbox run

Once approved, tiny-agents works on the owner's sandbox (`sandboxConnection()`),
with each shell step keyed by the hand-off's id so a restart repeats it
safely:

1. **Prepare.** Clone `https://github.com/<owner>/<name>` to
   `~/Code/<name>` if it is missing, fetch, and add the worktree
   `~/Code/.runs/<id>` on a new branch `ta/<slug>-<short id>` from the
   default branch. Then run .agents/setup, else install from the lockfile
   (`pnpm install`, `npm ci`, or nothing). A failure ends the run failed with
   the command's last lines.
2. **Work.** A conversation of the same bot gets the brief, the worktree's
   path and the rules: work only there, run the checks, do not commit, push
   or open pull requests. In that conversation `exec`, `read_file`,
   `edit_file` and `write_file` run without asking; the bot's own settings
   do not change. It ends when its turn ends, after `WORK_LIMIT_MS` (30
   minutes, then it is aborted), or at the gate's 150 tool calls.
3. **Finish.** tiny-agents runs the repository's check in the worktree:
   .agents/check, else the `verify` script, else `test`, else none. A
   failing check's last 200 lines go back to the conversation, at most
   `MAX_CHECK_FIXES` (2) times a round, counted from stored rows. Then it
   commits with the goal's first line, pushes, and opens the pull request:
   ready when the check passed, a draft when it failed or there was none.
   The bot's last message is the pull request's description and the
   report's summary; the checks in the report are the ones tiny-agents ran.
4. **Checked.** The report goes through the same GitHub check as T3 Code's.

`code_send` continues the run's conversation, and the finish runs again
after it. `code_stop` aborts the conversation at once and runs no finish.
The worktree is removed with `git worktree remove` once the hand-off is
final and its pull requests are merged or closed.

## Checked against GitHub

When a run settles with pull requests, the server reads each one with
`gh pr view` in the owner's sandbox, where `gh` is signed in: its state,
head commit and combined CI (green, red, pending or none). `verifyReport`
applies the rules:

- `done` with red CI, or a pull request said to be merged that GitHub does
  not show merged, becomes **Needs you**, with a one-line reason.
- Pending CI or armed auto-merge keeps the run open; GitHub is read again
  every `RECHECK_MS` (`handoffs.watch.ts`) until it settles or the run's deadline passes.
- When GitHub cannot be read (no sandbox, `gh` fails), the status stands and
  the card says **CI not checked** with the reason. Green is never claimed.

GitHub's facts are stored on the hand-off (`verification`), beside what
the worker said (`pullRequests`, `checks`). The result's shape,
`WorkerReport` and `HandoffVerification`, belongs to no single worker.

## Every hand-off ends

- Each MCP request to T3 Code gives up after `MCP_REQUEST_TIMEOUT_MS`
  (`packages/t3code/src/mcp.ts`), and open runs are
  read at the same time, so one slow run holds up no other.
- A run has a deadline, `RUN_DEADLINE_MS` (6 hours). Past it, a run with no
  answer shows **Failed**: "No answer from T3 Code in 6h." It does not ask
  the owner.
- A request that could not be sent because T3 Code was down is sent again,
  under the same id, once T3 Code answers a check. If T3 Code stays down
  past the deadline, the request shows **Failed** and is not sent later.
- `code_stop` steers the cancel into the orchestrator's running turn, or
  queues it when no turn runs. The hand-off shows **Stopping** until that
  turn ends, then **Stopped**.

## The result

The result returns to the chat, task or routine that asked, as **Reply from
T3 Code** or **Reply from the sandbox**. The reply leads with what GitHub says about each pull request.
The orchestrator's summary follows, labelled as T3 Code's own words, then the
checks it reports running, labelled as its own report. A chat shows a
hand-off card with the status, where it ran ("Ran in T3 Code", "Ran in the
sandbox"), the T3 Code thread, each pull request with GitHub's state and CI,
and the worker's summary.

When the orchestrator asks a question, the request shows under **Needs
you** with that question, and the owner's reply goes back to T3 Code.

## When T3 Code cannot take the work

The work goes to the sandbox when it can (see Which worker). When it cannot,
`code_start` fails with a message the bot relays, and the request is sent
once T3 Code is back. A request T3 Code accepts at the check but refuses at
the send also waits unsent: moving it to the sandbox would need a second
approval.

Why the work goes to one orchestrator thread:
[ADR 0101](../adr/0101-t3-code-work-goes-to-the-orchestrator-thread.md).
Why a result is checked against GitHub and every hand-off ends:
[ADR 0113](../adr/0113-a-coding-result-is-checked-against-github.md).
Why the sandbox is a second worker, and how it runs:
[ADR 0114](../adr/0114-coding-work-can-run-in-the-sandbox.md).
