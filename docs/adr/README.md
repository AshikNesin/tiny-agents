# Architecture Decision Records

ADRs record _why_ a decision was made — not what the code does. They are
written once, never edited (except status changes), and superseded rather
than deleted, so future sessions (human or AI) can reconstruct the reasoning
that the code alone cannot show.

## Conventions

- File naming: `NNNN-short-slug.md` (sequential, zero-padded).
- Structure: Status / Context / Decision / Consequences (+ Alternatives
  considered, links to related ADRs).
- Status is one of: `proposed`, `accepted`, `superseded by NNNN`, `reverted`.
- New ADRs are appended by number; supersedence is recorded in _both_ records.

## Index

| #    | Title                                                                                                                                                       | Status                                                         |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| 0001 | [Own the DLS on the shadcn stack, Kumo as reference](0001-own-dls-on-shadcn-stack.md)                                                                       | accepted (reinstated by 0003)                                  |
| 0002 | [Adopt @cloudflare/kumo directly](0002-adopt-kumo-directly.md)                                                                                              | reverted by 0003                                               |
| 0003 | [Revert Kumo adoption; reinstate own DLS](0003-revert-kumo-adoption.md)                                                                                     | accepted                                                       |
| 0004 | [Every bot has every built-in toolkit](0004-every-bot-has-every-toolkit.md)                                                                                 | accepted                                                       |
| 0005 | [Secrets bots use live outside the app](0005-secrets-live-outside-the-app.md)                                                                               | accepted (amended by 0015, 0017, 0027, 0045)                   |
| 0006 | [The computer is a desktop on the sandbox VM](0006-computer-is-a-desktop-on-the-sandbox-vm.md)                                                              | accepted (amended by 0058)                                     |
| 0007 | [A local sandbox container for machines off the tailnet](0007-local-sandbox-container.md)                                                                   | accepted                                                       |
| 0008 | [Claude subscription inference goes through Claude Code](0008-claude-code-engine.md)                                                                        | accepted (amended by 0010, 0014, 0016, 0018)                   |
| 0009 | [Coding goes to Shelley; tiny-agents is a client of its API](0009-shelley-is-the-coding-agent.md)                                                           | superseded by 0057                                             |
| 0010 | [The Claude worker runs on the sandbox, set up by the app](0010-claude-worker-runs-on-the-sandbox.md)                                                       | accepted (amends 0008; amended by 0013)                        |
| 0011 | [The Code page talks to coding agents through harness adapters](0011-code-harness-adapters.md)                                                              | accepted (amended by 0063, 0084; bare ids superseded by 0052)  |
| 0012 | [Claude Code's coding mode on the sandbox worker](0012-claude-code-coding-mode.md)                                                                          | accepted (amends 0008)                                         |
| 0013 | [One sandbox connection](0013-one-sandbox-connection.md)                                                                                                    | accepted (amends 0010)                                         |
| 0014 | [One Tool gate for both engines, behind a real AgentEngine seam](0014-tool-gate-and-engine-seam.md)                                                         | accepted (amends 0008; amended by 0016, 0018)                  |
| 0015 | [One secrets subsystem: the vault holds the app's own credentials too](0015-one-secrets-subsystem.md)                                                       | accepted (amends 0005; amended by 0019)                        |
| 0016 | [Models are owner data](0016-models-are-owner-data.md)                                                                                                      | accepted (amends 0008, 0014)                                   |
| 0017 | [Local is the only vault backend](0017-local-is-the-only-vault-backend.md)                                                                                  | accepted (amends 0005; amended by 0019, 0027)                  |
| 0018 | [Claude plan transcripts are durable entries](0018-claude-plan-transcripts-are-durable-entries.md)                                                          | accepted (amends 0008, 0014)                                   |
| 0019 | [Vault values live in a table, opened under their row's policy](0019-vault-values-table.md)                                                                 | accepted (amends 0015, 0017)                                   |
| 0020 | [A native Code harness on the agent runtime](0020-native-code-harness.md)                                                                                   | accepted                                                       |
| 0021 | [Code projects: a repository on the sandbox, a worktree per thread](0021-code-projects-and-worktrees.md)                                                    | accepted (amends 0012; amended by 0025, 0084)                  |
| 0022 | [GitHub through `gh` or a vault token; the app publishes](0022-github-through-gh-or-a-token.md)                                                             | accepted (amends 0015; amended by 0058)                        |
| 0023 | [Auto-fix: a pure decision, claimed passes, explicit trust and limits](0023-auto-fix.md)                                                                    | accepted                                                       |
| 0024 | [The GitHub App transport, auto-merge, checkpoints and the rest of phase 6](0024-code-github-app-and-checkpoints.md)                                        | accepted (amends 0021, 0022, 0023; amended by 0025)            |
| 0025 | [Steady diffs: one git reader, plumbing reads, pushed change versions](0025-steady-code-diffs.md)                                                           | accepted (amends 0021, 0024)                                   |
| 0026 | [Web Push is the push transport; the server holds no provider credentials](0026-web-push-transport.md)                                                      | accepted (amended by 0064)                                     |
| 0027 | [1Password Connect comes back, and runs inside the app's container](0027-1password-connect-runs-inside-the-app.md)                                          | accepted (amends 0005, 0017; Connect parts superseded by 0045) |
| 0028 | [Code carries no comments; decisions live in ADRs](0028-code-carries-no-comments.md)                                                                        | accepted                                                       |
| 0029 | [Decisions recorded from code comments: client components](0029-decisions-from-comments-client-components.md)                                               | accepted                                                       |
| 0030 | [Decisions recorded from code comments: web client](0030-decisions-from-comments-client.md)                                                                 | accepted                                                       |
| 0031 | [Decisions recorded from code comments: server API](0031-decisions-from-comments-server-api.md)                                                             | accepted (one-clock section superseded by 0086)                |
| 0032 | [Decisions recorded from code comments: server and scripts](0032-decisions-from-comments-server-and-scripts.md)                                             | accepted                                                       |
| 0033 | [Decisions recorded from code comments: agent packages](0033-decisions-from-comments-agent.md)                                                              | accepted                                                       |
| 0034 | [Decisions recorded from code comments: other packages](0034-decisions-from-comments-packages.md)                                                           | accepted                                                       |
| 0036 | [Decisions recorded from code comments: Android app](0036-decisions-from-comments-android.md)                                                               | accepted                                                       |
| 0037 | [Owner waits park the tool call](0037-owner-waits-park-the-tool-call.md)                                                                                    | accepted                                                       |
| 0038 | [Browser traffic goes through a pinning proxy](0038-browser-traffic-goes-through-a-pinning-proxy.md)                                                        | accepted (amends 0034)                                         |
| 0039 | [Code threads own their id, belong to a project, and record runs](0039-code-threads-and-runs.md)                                                            | accepted (amended by 0084)                                     |
| 0040 | [A project chat is a bot tied to one Code project](0040-project-chat-is-a-bot.md)                                                                           | accepted (amended by 0084)                                     |
| 0041 | [Bots share what the owner sets up, guests included](0041-bots-share-what-the-owner-sets-up.md)                                                             | accepted (extends 0004)                                        |
| 0042 | [Code threads use the owner's shared connections and skills](0042-code-threads-use-shared-connections.md)                                                   | accepted (extends 0041; amended by 0046)                       |
| 0043 | [Bot avatars load from DiceBear](0043-bot-avatars-from-dicebear.md)                                                                                         | accepted                                                       |
| 0044 | [Base UI replaces Radix as the one primitive layer](0044-base-ui-replaces-radix.md)                                                                         | accepted (amends 0001, 0003)                                   |
| 0045 | [1Password through service accounts; Connect is removed](0045-1password-through-service-accounts.md)                                                        | accepted (supersedes 0027's Connect parts, amends 0005)        |
| 0046 | [Code threads reach every connection and skill a bot chat reaches](0046-code-threads-reach-what-any-bot-reaches.md)                                         | accepted (amends 0042)                                         |
| 0047 | [The sandbox and the model layer are their own packages](0047-sandbox-and-models-are-their-own-packages.md)                                                 | accepted                                                       |
| 0048 | [Server state lives in one App root](0048-one-app-root.md)                                                                                                  | accepted                                                       |
| 0049 | [Settling follows activity levels, not a once-per-turn edge](0049-settling-follows-activity-levels.md)                                                      | accepted                                                       |
| 0050 | [Retired modules stay gone; narrowed modules keep their names](0050-retired-modules-stay-gone.md)                                                           | accepted                                                       |
| 0051 | [API wire types live once, in `shared/api`](0051-wire-types-live-in-shared-api.md)                                                                          | accepted                                                       |
| 0052 | [Code thread ids always carry their instance](0052-thread-ids-always-carry-their-instance.md)                                                               | accepted (supersedes 0011's bare-id rule)                      |
| 0053 | [Artifacts are tool-written versions, rendered in a sandboxed frame](0053-artifacts-are-tool-written-versions-in-a-sandboxed-frame.md)                      | accepted; tools, scope and ids amended by 0083                 |
| 0054 | [A sandbox machine below the connection](0054-a-sandbox-machine-below-the-connection.md)                                                                    | accepted (amends 0013)                                         |
| 0055 | [The sandbox can run on an AWS Lambda MicroVM](0055-aws-lambda-microvm-sandbox.md)                                                                          | accepted                                                       |
| 0056 | [An endpoint is declared once, as a descriptor in `shared/api`](0056-an-endpoint-is-declared-once.md)                                                       | accepted (amended by 0068)                                     |
| 0057 | [Code drops Shelley; Native and Claude Code are the harnesses](0057-drop-shelley.md)                                                                        | accepted (supersedes 0009)                                     |
| 0058 | [Secrets reach the sandbox through trusted paths only](0058-secrets-reach-the-sandbox-through-trusted-paths-only.md)                                        | accepted (amends 0006, 0022)                                   |
| 0059 | [Agent instructions live in checks, not prose](0059-agent-instructions-live-in-checks.md)                                                                   | accepted                                                       |
| 0060 | [A small core, and features as plugins](0060-a-small-core-and-plugins.md)                                                                                   | accepted (amended by 0062, 0069, 0071)                         |
| 0061 | [One connection per tab for every event stream](0061-one-stream-connection-per-tab.md)                                                                      | accepted (amended by 0068)                                     |
| 0062 | [Plugins declare their feature switch and defaults; one turn lifecycle](0062-plugins-declare-their-gating-and-one-turn-lifecycle.md)                        | accepted (amends 0060)                                         |
| 0063 | [Code drivers share one thread book](0063-code-drivers-share-one-thread-book.md)                                                                            | accepted (amends 0011)                                         |
| 0064 | [One notification pipeline; channels are delivery adapters](0064-one-notification-pipeline.md)                                                              | accepted (amends 0026)                                         |
| 0065 | [A Code thread decides once when its data is stale](0065-a-code-thread-decides-once-when-its-data-is-stale.md)                                              | accepted                                                       |
| 0066 | [A composer keeps its draft until the send is accepted](0066-a-composer-keeps-its-draft-until-the-send-is-accepted.md)                                      | accepted                                                       |
| 0067 | [Owner-only tools are checked once, in the gate](0067-owner-only-tools-are-checked-in-the-gate.md)                                                          | accepted                                                       |
| 0068 | [An event stream is declared once, as a `stream()` descriptor](0068-an-event-stream-is-declared-once.md)                                                    | accepted (amends 0056, 0061)                                   |
| 0069 | [A plugin declares its provider kind's rules](0069-a-plugin-declares-its-provider-kind.md)                                                                  | accepted (amends 0060)                                         |
| 0070 | [The fake runtime stays for states the real one cannot reach](0070-the-fake-runtime-stays-for-states-the-real-one-cannot-reach.md)                          | accepted                                                       |
| 0071 | [Where the sandbox runs is a plugin](0071-where-the-sandbox-runs-is-a-plugin.md)                                                                            | accepted (builds on 0054, amends 0060; amended by 0072)        |
| 0072 | [A provider's machine lives in the sandbox SDK](0072-provider-machines-live-in-the-sandbox-sdk.md)                                                          | accepted (amends 0071)                                         |
| 0073 | [Browser and computer use are SDKs](0073-browser-and-computer-sdks.md)                                                                                      | accepted                                                       |
| 0074 | [Bots search past chats on demand](0074-bots-search-past-chats-on-demand.md)                                                                                | accepted                                                       |
| 0075 | [Docker image runs on a pointer-compression Node build](0075-docker-image-on-pointer-compression-node.md)                                                   | accepted                                                       |
| 0076 | [CI gates fit the small tiny-ci runners](0076-ci-gates-fit-small-runners.md)                                                                                | accepted                                                       |
| 0078 | [Tiered sandbox execution, proxy-custody secrets, and event-driven tools](0078-tiered-sandbox-proxy-secrets-and-event-driven-tools.md)                      | accepted                                                       |
| 0079 | [Ambient vault manifest, hardened proxy custody, and risk-tiered approvals](0079-ambient-vault-proxy-custody-and-risk-tiered-tools.md)                      | accepted                                                       |
| 0080 | [Frozen tool surface, durable universal codemode, and cache-safe discovery](0080-frozen-tool-surface-and-universal-codemode.md)                             | accepted (amends 0004, 0078)                                   |
| 0081 | [An outside assistant borrows a bot's tools over MCP](0081-an-outside-assistant-borrows-a-bots-tools-over-mcp.md)                                           | accepted                                                       |
| 0082 | [Hybrid computer-use primitive: persistent daemon, semantic AX, and cache-safe vision](0082-hybrid-computer-use-daemon-and-semantic-primitive.md)           | accepted (amends 0006, 0073); phases 0 to 3 built              |
| 0082 | [Hybrid computer-use primitive: persistent daemon, semantic AX, and cache-safe vision](0082-hybrid-computer-use-daemon-and-semantic-primitive.md)           | proposed (amends 0006, 0073)                                   |
| 0083 | [Artifacts belong to the bot, and three tools edit them](0083-artifacts-belong-to-the-bot-and-three-tools-edit-them.md)                                     | accepted (amends 0053)                                         |
| 0084 | [Outside coding workers plug in through five verbs, and the app enforces the finish](0084-code-workers-and-app-enforced-finish.md)                          | accepted (amends 0011, 0021, 0039, 0040)                       |
| 0085 | [A custom endpoint is connected by its URL and key](0085-a-custom-endpoint-is-connected-by-url-and-key.md)                                                  | accepted (amends 0016)                                         |
| 0086 | [Routines run on a one-minute tick, in their own time zone, and post into the bot's chat](0086-routines-run-on-a-one-minute-tick-and-post-into-the-chat.md) | accepted (supersedes part of 0031)                             |
| 0087 | [A thread may work in the project's checkout instead of a worktree](0087-a-thread-may-work-in-the-project-checkout.md)                                      | accepted (amends 0021, 0039)                                   |
| 0088 | [A task is handed work with its own thread](0088-a-task-is-handed-work-with-its-own-thread.md)                                                              | accepted (amended by 0100)                                     |
| 0089 | [Home is the landing page, and a task has a page with its code inline](0089-home-is-the-landing-page-and-a-task-has-a-page.md)                              | accepted (builds on 0088)                                      |
| 0090 | [A bot checks in on its own and suggests work](0090-bots-check-in-and-suggest-work.md)                                                                      | accepted (builds on 0088)                                      |
| 0091 | [Home is the one list of open work](0091-home-is-the-one-list-of-open-work.md)                                                                              | accepted (builds on 0089)                                      |
| 0092 | [A watch is a task that keeps looking, and self-started turns have a daily limit](0092-a-watch-is-a-task-that-keeps-looking.md)                             | accepted (builds on 0090)                                      |
| 0093 | [Answer on Home, a fourth level, and the tool pages move into the menu](0093-answer-on-home-and-the-fourth-level.md)                                        | accepted (builds on 0090, 0091, 0092)                          |
| 0094 | [Close in one tap, held suggestions, and the morning brief](0094-close-in-one-tap-held-suggestions-and-the-brief.md)                                        | accepted (builds on 0090, 0093)                                |
| 0095 | [One unit of work: routine trouble, review verdicts, and where code runs](0095-one-unit-of-work.md)                                                         | accepted (builds on 0093, 0094)                                |
| 0096 | [Action classes, watch webhooks, and check-ins that read the repository](0096-action-classes-watch-hooks-and-repository-check-ins.md)                       | accepted (builds on 0090, 0092, 0093)                          |
| 0097 | [A task's thread is drawn by the chat's own transcript and composer](0097-a-task-thread-is-drawn-by-the-chat.md)                                            | accepted (amends 0088, 0089)                                   |
| 0098 | [The Code app, the Routines and Traces pages, past chats and the bot's tool settings are removed](0098-remove-the-old-surfaces.md)                          | accepted (amends 0039, 0074, 0086, 0093, 0097)                 |
| 0099 | [An artifact opens beside the conversation, and the URL names it](0099-an-artifact-opens-beside-the-conversation.md)                                        | accepted (builds on 0053, 0083, 0097)                          |
| 0100 | [Code work goes to T3 Code by default](0100-code-work-goes-to-t3-code-by-default.md)                                                                        | accepted (amends 0088, 0095)                                   |
| 0101 | [T3 Code work goes to the owner's orchestrator thread](0101-t3-code-work-goes-to-the-orchestrator-thread.md)                                                | accepted (builds on 0100)                                      |
| G4   | [Hono + Drizzle on SQLite, for Node and Cloudflare Workers](0004-hono-drizzle-sqlite-workers.md)                                                            | accepted (groot)                                               |
| G5   | [Base UI replaces Radix as the one primitive layer](0005-base-ui-replaces-radix.md)                                                                         | accepted (groot; the same decision as 0044)                    |

`G4` is groot's ADR 0004, synced from the boilerplate; tiny-agents' own 0004
predates it. tiny-agents runs on Node only (Chromium, ssh2, the agent store),
so the Workers half of G4 does not apply here. `G5` is groot's ADR 0005,
which upstreamed tiny-agents' 0044.
