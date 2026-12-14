# Code

tiny-agents writes no code itself. A bot hands coding work to
[T3 Code](https://github.com/pingdotgg/t3code), a separate product on the
owner's machine, and reports what comes back. tiny-agents clones no
repository, never calls GitHub and names no branch: the owner's T3 Code
orchestrator thread chooses the project, the branch, the pull request and
the merge.

## What ships

| Piece                                                     | Where                                 |
| --------------------------------------------------------- | ------------------------------------- |
| The bots' `code_*` tools                                  | `packages/agent/src/toolkits/code.ts` |
| The request, reply and cancel text, and the result schema | `packages/t3code/src/index.ts`        |
| The T3 Code MCP client                                    | `packages/t3code/src/mcp.ts`          |
| Settings, sign-in and the hand-off on the server          | `apps/web/src/server/api/t3code/`     |

## Setup

Settings → **T3 Code** (`/settings/t3code`) takes the server URL, an access
token or **Sign in**, and the id of the orchestrator thread. **Check
connection** says whether T3 Code answers.

The sign-in token is refreshed when T3 Code gives a refresh token. When it
gives none, **sign in again** shows under Needs you, with a notification,
before the token expires.

## The hand-off

A bot starts coding work with `code_start`: a brief and, when it knows one,
a repository as `owner/name`. tiny-agents sends one queued message to the
orchestrator thread. The message opens with a marker that carries the
request's id, so the thread can tell requests apart. A follow-up
(`code_send`) and a stop (`code_stop`) each send one more message with their
own marker. `code_read` reads a request's state and `code_list` lists the
requests. The markers and the message text live in
`packages/t3code/src/index.ts`.

The orchestrator answers through structured output: a status, a summary,
the T3 Code threads and pull requests it used and, when only the owner can
decide, a question. The schema is `ORCHESTRATOR_OUTPUT_SCHEMA` in the same
file.

## The result

The result returns to the chat, task or routine that asked, as **Reply from
T3 Code**. A chat shows a hand-off card with the status, the T3 Code thread
and the pull request URLs.

When the orchestrator asks a question, the request shows under **Needs
you** with that question, and the owner's reply goes back to T3 Code.

## When T3 Code cannot take the work

`code_start` fails with a message the bot relays when T3 Code is not set
up, the orchestrator thread is not set, or T3 Code cannot be reached. A
task that needed the hand-off shows as needing the owner. Nothing runs on
this server instead.

Why the work goes to one orchestrator thread:
[ADR 0101](../adr/0101-t3-code-work-goes-to-the-orchestrator-thread.md).
