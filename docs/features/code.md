# Code

tiny-agents writes no code itself. A bot hands coding work to
[T3 Code](https://github.com/pingdotgg/t3code), a separate product on the
owner's machine, and reports what comes back. tiny-agents clones no
repository, writes nothing to GitHub and names no branch: the owner's T3 Code
orchestrator thread chooses the project, the branch, the pull request and
the merge. tiny-agents only reads the pull requests T3 Code names, to check
what it says.

## What ships

| Piece                                                     | Where                                       |
| --------------------------------------------------------- | ------------------------------------------- |
| The bots' `code_*` tools                                  | `packages/agent/src/toolkits/code.ts`       |
| The request, reply and cancel text, and the result schema | `packages/t3code/src/index.ts`              |
| The T3 Code MCP client                                    | `packages/t3code/src/mcp.ts`                |
| Settings, sign-in and the hand-off on the server          | `apps/web/src/server/api/t3code/`           |
| The result shape any worker writes                        | `apps/web/src/shared/api/handoff-result.ts` |
| The GitHub check and its rules                            | `handoffs.verify.ts`, `handoffs.github.ts`  |

## Setup

Settings → **T3 Code** (`/settings/t3code`) takes the server URL, an access
token or **Sign in**, and the id of the orchestrator thread. **Check
connection** says whether T3 Code answers.

The sign-in token is refreshed when T3 Code gives a refresh token. When it
gives none, **sign in again** shows under Needs you, with a notification,
before the token expires.

## The hand-off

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
  answer shows **Needs you**: "No answer from T3 Code in 6h."
- A request that could not be sent because T3 Code was down is sent again,
  under the same id, once T3 Code answers a check.
- `code_stop` steers the cancel into the orchestrator's running turn, or
  queues it when no turn runs. The hand-off shows **Stopping** until that
  turn ends, then **Stopped**.

## The result

The result returns to the chat, task or routine that asked, as **Reply from
T3 Code**. The reply leads with what GitHub says about each pull request.
The orchestrator's summary follows, labelled as T3 Code's own words, then the
checks it reports running, labelled as its own report. A chat shows a
hand-off card with the status, the T3 Code thread, each pull request with
GitHub's state and CI, and T3 Code's summary.

When the orchestrator asks a question, the request shows under **Needs
you** with that question, and the owner's reply goes back to T3 Code.

## When T3 Code cannot take the work

`code_start` fails with a message the bot relays when T3 Code is not set
up, the orchestrator thread is not set, or T3 Code cannot be reached. A
task that needed the hand-off shows as needing the owner until the request
is sent once T3 Code is back. Nothing runs on this server instead.

Why the work goes to one orchestrator thread:
[ADR 0101](../adr/0101-t3-code-work-goes-to-the-orchestrator-thread.md).
Why a result is checked against GitHub and every hand-off ends:
[ADR 0113](../adr/0113-a-coding-result-is-checked-against-github.md).
