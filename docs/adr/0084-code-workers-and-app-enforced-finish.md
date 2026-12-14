# ADR 0084: Outside coding workers plug in through five verbs, and the app enforces the finish

- Status: **reverted** by the move to T3 Code only ([Code](../features/code.md)); before that accepted (amends [0011](0011-code-harness-adapters.md), [0021](0021-code-projects-and-worktrees.md), [0039](0039-code-threads-and-runs.md), [0040](0040-project-chat-is-a-bot.md); the Amp worker is removed by [0102](0102-remove-claude-and-amp.md), the contract stays)
- Date: 2026-12-12

## Context

A bot hands coding work to a coding agent and reports the result. Three
things made that harder than it should be:

- **Adding an agent meant implementing the whole harness contract.**
  `HarnessInstance` (ADR 0011) has thirteen required methods and about
  twenty-five optional ones, because it serves the Code page: live items,
  diffs, files, approvals. An agent that runs somewhere else (Amp's hosted
  threads, a T3 Code server on another machine) can offer none of that. It
  can start work, take a message, say whether it is working and give its
  last answer.
- **A project was a checkout on the sandbox** (ADR 0021). Work done on
  someone else's machine has no worktree here, so it had no place in a
  project.
- **Quality was a sentence in the prompt.** The project's check command was
  written into the first message ("run it before you report done"), and the
  pull request was opened only when the owner pressed Publish. A model that
  skipped the check, or a bot that forgot to ask for a PR, produced work
  nobody had verified.

The research is in `research_notes/Code and projects primitive redesign/`
and the design in `reports/Code and projects primitive redesign.md`.

## Decision

- **A worker is five verbs** (`CodeWorker` in
  `packages/code/src/contracts/worker.ts`): `start`, `send`, `status`,
  `result`, and `cancel` when the worker can. It declares what it cannot do
  (`capabilities`) and what a project must tell it (`binding`: Amp's
  project, T3 Code's project id). Besides the verbs it answers `check`:
  one cheap call that proves its settings work (amended after the first
  release, when a saved but wrong token still showed Connected). Nothing
  else is required of a provider. A worker that can list its own projects
  adds `binding.suggest`, so a project picks from a list, and a task for a
  project with no binding takes the one listed project that is a checkout
  of its repository.
- **One adapter turns a worker into a harness** (`createWorkerHarness` in
  `packages/code/src/server/worker-harness.ts`). The hub, the watcher,
  hand-offs, pulls and the Code page already speak `HarnessInstance`, so the
  adapter is the only new code they need. It keeps a small log per thread
  and polls `status` on a timer; a webhook may shorten the wait later but
  nothing depends on one. A worker shows Connected only after its check
  passed; a failed check keeps it from new tasks and is tried again every
  `RECHECK_MS`, on every save of its settings, and from **Check
  connection**. `idle` is believed only after the worker has been
  seen working, or after a settle window, because a remote status has no
  turn identity.
- **Providers are plugins.** A plugin offers `surface.codeWorker` with its
  settings; the registry wraps each offer. Amp is `@tiny-agents/amp` and
  T3 Code is `@tiny-agents/t3code`, each one package and one plugin file.
  Native also arrives through the code plugin's `codeHarness`, so
  `buildHarnesses` names no provider.
- **A project binds each outside worker** (`settings.workers`). A task for
  an outside worker has no worktree: the app picks a branch name that is
  free on GitHub, passes repository, branch and base to the worker, and
  stores the thread with `worktree` null.
- **Git is the contract with an outside worker.** When its turn ends the app
  looks the branch up on GitHub (`branchHead`, `compare` in
  `packages/github/src/client.ts`) and opens or adopts the pull request from
  there. What the worker says it did is a summary, never the evidence.
- **The app runs the finish** (`finishTurn` in `code.finish.ts`), for
  bot-started work, before the bot hears anything. In the sandbox it runs
  the project's check command itself. A failure goes back to the worker with
  the output, at most `MAX_CHECK_BOUNCES` times in a row, counted from the
  thread's runs so a restart cannot reset it. On a pass, or with no check, it
  commits what is left, pushes and opens the pull request when the project's
  `autoPublish` is on. The bot's report carries the check result and the PR
  link. Code offers a publisher socket (`offerPublisher`); the pulls plugin
  fills it, so Code still imports nothing from pulls (ADR 0060).
- **Bots get one toolkit of five tools**: `code_start` (a brief: goal,
  done_when, constraints, pointers), `code_send`, `code_read`, `code_list`,
  `code_stop`. The task argument may be left out and means this chat's
  latest task. `code_status`, `code_models`, `code_resolve` and the separate
  `project` toolkit are gone; a project chat gets the same toolkit with the
  coordinator's rules.
- **A project is found without ceremony**: by name, `owner/name` or URL (an
  unknown repository is added), else the only project, else the one this
  chat last used.
- **Each asking conversation gets the finish.** A hand-off is per bot,
  thread and conversation; a follow-up from another conversation records its
  own instead of moving the first one.
- **A worker behind MCP OAuth gets a Sign in button, not a token field to
  fill.** T3 Code's `/mcp` hands tokens only to OAuth clients, and its
  sign-in page never shows one to copy, so a pasted-token field had no
  honest way to be filled. The worker declares `signIn` (which setting, which
  `/mcp`); the Code feature runs the flow with the MCP SDK's `auth()`, the
  same one Connections uses, and saves the token in that setting so the
  worker's client is unchanged. A sign-in in progress lives in memory on the
  App root: losing it to a restart costs one more click, and keeping nothing
  on disk keeps no half-made credential. T3 Code grants no refresh token, so
  there is no renewal: after 30 days the check fails and asks for Sign in.

## Consequences

- A new outside agent is one package implementing five functions and one
  plugin file. No core file names it.
- An outside worker's thread has no diff, file tree, approvals or rewind in
  the Code page. The page shows its messages and its pull request, and links
  to the worker's own page.
- The check runs twice when the worker also ran it. That is the price of not
  trusting the report.
- A bot-started task opens a draft PR without being asked. A project that
  does not want that turns `autoPublish` off.
- Amp cannot cancel a thread or look one up with a personal access token, so
  `code_stop` says so for Amp, and a start whose answer is lost can run
  twice. The worker's `capabilities` state both.
- A project still needs a checkout on the sandbox to be added, even when
  only outside workers will use it.
- A start interrupted by a restart before its thread was recorded is still
  refused on replay rather than repeated.

## Alternatives considered

- **Make every harness implement the five verbs and rebuild the Code page on
  them.** One contract instead of two, but it throws away the live view of
  Native and Claude Code threads to make room for agents that cannot have
  one. The adapter gives outside workers a place without that loss.
- **Let the model wait** with a `code_wait` tool. Every poll is a model turn
  and tokens; the app can wait for free.
- **Trust the worker's own "tests pass".** It is the cheapest and it is the
  failure this change exists to remove.
- **A webhook per provider as the way to learn a turn ended.** Amp offers
  none to a personal token and T3 Code's leases expire in an hour; polling
  works for all of them.
