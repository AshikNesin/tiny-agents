# Architecture Decision Records

ADRs record _why_ a decision was made — not what the code does. They are
written once, never edited (except status changes), and superseded rather
than deleted, so future sessions (human or AI) can reconstruct the reasoning
that the code alone cannot show. The one exception: an ADR whose whole subject
was code that has since been deleted is removed with it, so agents don't copy
a design that no longer exists. Git history keeps it; a kept ADR that cited it
names the removing commit in plain text instead of a link.

## Conventions

- File naming: `NNNN-short-slug.md` (sequential, zero-padded). Take the next
  free number, which `pnpm check:adr-index` prints.
- Structure: Status / Context / Decision / Consequences (+ Alternatives
  considered, links to related ADRs).
- Status is one of: `proposed`, `accepted`, `superseded by NNNN`, `reverted`.
- Supersedence is recorded in _both_ records.
- The index below is generated: never edit it. After adding an ADR, or changing
  a title or status, run `pnpm gen:adr-index` and `git add` the files, since
  `pnpm check:doc-refs` sees only tracked ones. The same command settles a merge
  conflict inside the index.
- In the index, `see` names the later ADRs that a status line cites as changing
  the record; the file says what each one changed.
- `0004-hono-drizzle-sqlite-workers.md`, `0005-base-ui-replaces-radix.md` and
  `0006-one-ai-provider-layer.md` carry groot's numbers, because they are synced
  from the boilerplate; tiny-agents had already used all three. The first is
  about Node and Cloudflare Workers, and tiny-agents runs on Node only
  (Chromium, ssh2, the agent store), so its Workers half does not apply here.
  The second upstreamed tiny-agents' 0044. The third upstreamed the model layer
  this app adopted back in 0137.

## Index

| #    | Title                                                                                                                                                       | Status                                                        |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| 0001 | [Own the DLS on the shadcn stack, with Kumo as reference](0001-own-dls-on-shadcn-stack.md)                                                                  | accepted (see 0002, 0003, 0005)                               |
| 0002 | [Adopt @cloudflare/kumo directly (no facade)](0002-adopt-kumo-directly.md)                                                                                  | reverted (see 0003)                                           |
| 0003 | [Revert Kumo adoption; reinstate own DLS on shadcn stack](0003-revert-kumo-adoption.md)                                                                     | accepted (see 0005)                                           |
| 0004 | [Every bot has every built-in toolkit](0004-every-bot-has-every-toolkit.md)                                                                                 | accepted                                                      |
| 0004 | [Hono + Drizzle on SQLite, deployable to Node and Cloudflare Workers](0004-hono-drizzle-sqlite-workers.md)                                                  | accepted                                                      |
| 0005 | [Base UI replaces Radix as the one primitive layer](0005-base-ui-replaces-radix.md)                                                                         | accepted                                                      |
| 0005 | [Secrets bots use live outside the app; the model only sees handles](0005-secrets-live-outside-the-app.md)                                                  | accepted (see 0015, 0017, 0027, 0045)                         |
| 0006 | [The computer is a desktop on the sandbox VM](0006-computer-is-a-desktop-on-the-sandbox-vm.md)                                                              | accepted (see 0058, 0082)                                     |
| 0006 | [One AI provider layer in @groot/ai](0006-one-ai-provider-layer.md)                                                                                         | accepted                                                      |
| 0007 | [A local sandbox container for machines off the tailnet](0007-local-sandbox-container.md)                                                                   | accepted                                                      |
| 0007 | [One contract per API slice, not Hono RPC](0007-one-contract-per-api-slice.md)                                                                              | accepted                                                      |
| 0008 | [One declaration per feature](0008-one-declaration-per-feature.md)                                                                                          | accepted                                                      |
| 0013 | [One sandbox connection](0013-one-sandbox-connection.md)                                                                                                    | accepted (see 0054)                                           |
| 0014 | [One Tool gate for both engines, behind a real AgentEngine seam](0014-tool-gate-and-engine-seam.md)                                                         | accepted (see 0016, 0018, 0102)                               |
| 0015 | [One secrets subsystem: the vault holds the app's own credentials too](0015-one-secrets-subsystem.md)                                                       | accepted (see 0019)                                           |
| 0016 | [Models are owner data](0016-models-are-owner-data.md)                                                                                                      | accepted (see 0102)                                           |
| 0017 | [Local is the only vault backend; the 1Password Connect adapter is removed](0017-local-is-the-only-vault-backend.md)                                        | accepted (see 0019, 0027)                                     |
| 0019 | [Vault values live in a table, opened under their row's policy; connection header values are vault items](0019-vault-values-table.md)                       | accepted                                                      |
| 0026 | [Web Push is the push transport; the server holds no provider credentials](0026-web-push-transport.md)                                                      | accepted (see 0064)                                           |
| 0027 | [1Password Connect comes back, and runs inside the app's container](0027-1password-connect-runs-inside-the-app.md)                                          | accepted (see 0045)                                           |
| 0028 | [Code carries no comments; decisions live in ADRs](0028-code-carries-no-comments.md)                                                                        | accepted (see 0137)                                           |
| 0029 | [Decisions recorded from code comments: client components](0029-decisions-from-comments-client-components.md)                                               | accepted                                                      |
| 0030 | [Decisions recorded from code comments: web client](0030-decisions-from-comments-client.md)                                                                 | accepted                                                      |
| 0031 | [Decisions recorded from code comments: server API](0031-decisions-from-comments-server-api.md)                                                             | accepted (see 0086)                                           |
| 0032 | [Decisions recorded from code comments: server and scripts](0032-decisions-from-comments-server-and-scripts.md)                                             | accepted                                                      |
| 0033 | [Decisions recorded from code comments: agent, Claude worker and models](0033-decisions-from-comments-agent.md)                                             | accepted (see 0102)                                           |
| 0034 | [Decisions recorded from code comments: packages](0034-decisions-from-comments-packages.md)                                                                 | accepted                                                      |
| 0036 | [Decisions recorded from code comments: Android app](0036-decisions-from-comments-android.md)                                                               | accepted                                                      |
| 0037 | [Owner waits park the tool call](0037-owner-waits-park-the-tool-call.md)                                                                                    | accepted                                                      |
| 0038 | [Browser traffic goes through a pinning proxy](0038-browser-traffic-goes-through-a-pinning-proxy.md)                                                        | accepted                                                      |
| 0041 | [Bots share what the owner sets up, guests included](0041-bots-share-what-the-owner-sets-up.md)                                                             | accepted                                                      |
| 0043 | [Bot avatars load from DiceBear](0043-bot-avatars-from-dicebear.md)                                                                                         | accepted                                                      |
| 0044 | [Base UI replaces Radix as the one primitive layer](0044-base-ui-replaces-radix.md)                                                                         | accepted                                                      |
| 0045 | [1Password through service accounts; Connect is removed](0045-1password-through-service-accounts.md)                                                        | accepted                                                      |
| 0047 | [The sandbox and the model layer are their own packages](0047-sandbox-and-models-are-their-own-packages.md)                                                 | accepted (see 0137)                                           |
| 0048 | [Server state lives in one App root](0048-one-app-root.md)                                                                                                  | accepted                                                      |
| 0049 | [Settling follows activity levels, not a once-per-turn edge](0049-settling-follows-activity-levels.md)                                                      | accepted                                                      |
| 0050 | [Retired modules stay gone; narrowed modules keep their names](0050-retired-modules-stay-gone.md)                                                           | accepted                                                      |
| 0051 | [API wire types live once, in `shared/api`](0051-wire-types-live-in-shared-api.md)                                                                          | accepted                                                      |
| 0053 | [Artifacts are tool-written versions, rendered in a sandboxed frame](0053-artifacts-are-tool-written-versions-in-a-sandboxed-frame.md)                      | accepted (see 0083)                                           |
| 0054 | [A sandbox machine below the connection](0054-a-sandbox-machine-below-the-connection.md)                                                                    | accepted                                                      |
| 0055 | [The sandbox can run on an AWS Lambda MicroVM](0055-aws-lambda-microvm-sandbox.md)                                                                          | accepted                                                      |
| 0056 | [An endpoint is declared once, as a descriptor in `shared/api`](0056-an-endpoint-is-declared-once.md)                                                       | accepted (see 0068)                                           |
| 0058 | [Secrets reach the sandbox through trusted paths only](0058-secrets-reach-the-sandbox-through-trusted-paths-only.md)                                        | accepted                                                      |
| 0059 | [Agent instructions live in checks, not prose](0059-agent-instructions-live-in-checks.md)                                                                   | accepted                                                      |
| 0060 | [A small core, and features as plugins](0060-a-small-core-and-plugins.md)                                                                                   | accepted (see 0062, 0069, 0071, 0102, 0122, 0123, 0124, 0125) |
| 0061 | [One connection per tab for every event stream](0061-one-stream-connection-per-tab.md)                                                                      | accepted (see 0068, 0106)                                     |
| 0062 | [Plugins declare their feature switch and defaults; one turn lifecycle](0062-plugins-declare-their-gating-and-one-turn-lifecycle.md)                        | accepted                                                      |
| 0064 | [One notification pipeline; channels are delivery adapters](0064-one-notification-pipeline.md)                                                              | accepted                                                      |
| 0066 | [A composer keeps its draft until the send is accepted](0066-a-composer-keeps-its-draft-until-the-send-is-accepted.md)                                      | accepted                                                      |
| 0067 | [Owner-only tools are checked once, in the gate](0067-owner-only-tools-are-checked-in-the-gate.md)                                                          | accepted                                                      |
| 0068 | [An event stream is declared once, as a `stream()` descriptor](0068-an-event-stream-is-declared-once.md)                                                    | accepted                                                      |
| 0070 | [The fake runtime stays for states the real one cannot reach](0070-the-fake-runtime-stays-for-states-the-real-one-cannot-reach.md)                          | accepted                                                      |
| 0071 | [Where the sandbox runs is a plugin](0071-where-the-sandbox-runs-is-a-plugin.md)                                                                            | accepted (see 0072, 0122)                                     |
| 0072 | [A provider's machine lives in the sandbox SDK](0072-provider-machines-live-in-the-sandbox-sdk.md)                                                          | accepted                                                      |
| 0073 | [Browser and computer use are SDKs](0073-browser-and-computer-sdks.md)                                                                                      | accepted                                                      |
| 0074 | [Bots search past chats on demand](0074-bots-search-past-chats-on-demand.md)                                                                                | accepted                                                      |
| 0075 | [Docker image runs on a pointer-compression Node build](0075-docker-image-on-pointer-compression-node.md)                                                   | accepted                                                      |
| 0076 | [CI gates fit the small tiny-ci runners](0076-ci-gates-fit-small-runners.md)                                                                                | accepted                                                      |
| 0077 | [Memory is a 3-tier tree of virtual Markdown pages](0077-memory-pages-markdown-primitive.md)                                                                | accepted                                                      |
| 0078 | [Tiered sandbox execution, proxy-custody secrets, and event-driven tools](0078-tiered-sandbox-proxy-secrets-and-event-driven-tools.md)                      | accepted                                                      |
| 0079 | [Ambient vault manifest, hardened proxy custody, and risk-tiered approvals](0079-ambient-vault-proxy-custody-and-risk-tiered-tools.md)                      | accepted                                                      |
| 0080 | [Frozen tool surface, durable universal codemode, and cache-safe discovery](0080-frozen-tool-surface-and-universal-codemode.md)                             | accepted (see 0118)                                           |
| 0081 | [An outside assistant borrows a bot's tools over MCP](0081-an-outside-assistant-borrows-a-bots-tools-over-mcp.md)                                           | accepted                                                      |
| 0082 | [Hybrid computer-use primitive: persistent daemon, semantic AX, and cache-safe vision](0082-hybrid-computer-use-daemon-and-semantic-primitive.md)           | accepted                                                      |
| 0083 | [Artifacts belong to the bot, and three tools edit them](0083-artifacts-belong-to-the-bot-and-three-tools-edit-them.md)                                     | accepted                                                      |
| 0085 | [A custom endpoint is connected by its URL and key](0085-a-custom-endpoint-is-connected-by-url-and-key.md)                                                  | accepted                                                      |
| 0086 | [Routines run on a one-minute tick, in their own time zone, and post into the bot's chat](0086-routines-run-on-a-one-minute-tick-and-post-into-the-chat.md) | accepted                                                      |
| 0088 | [A task is handed work with its own thread](0088-a-task-is-handed-work-with-its-own-thread.md)                                                              | accepted (see 0097, 0100, 0103, 0117)                         |
| 0089 | [Home is the landing page, and a task has a page with its code inline](0089-home-is-the-landing-page-and-a-task-has-a-page.md)                              | accepted (see 0097, 0105, 0117)                               |
| 0090 | [A bot checks in on its own and suggests work](0090-bots-check-in-and-suggest-work.md)                                                                      | accepted                                                      |
| 0091 | [Home is the one list of open work](0091-home-is-the-one-list-of-open-work.md)                                                                              | accepted (see 0157)                                           |
| 0092 | [A watch is a task that keeps looking, and self-started turns have a daily limit](0092-a-watch-is-a-task-that-keeps-looking.md)                             | accepted (see 0157)                                           |
| 0093 | [Answer on Home, a fourth level, and the tool pages move into the menu](0093-answer-on-home-and-the-fourth-level.md)                                        | accepted (see 0103, 0157)                                     |
| 0094 | [Close in one tap, held suggestions, and the morning brief](0094-close-in-one-tap-held-suggestions-and-the-brief.md)                                        | accepted (see 0157)                                           |
| 0095 | [One unit of work: routine trouble, review verdicts, and where code runs](0095-one-unit-of-work.md)                                                         | accepted (see 0100, 0157)                                     |
| 0096 | [Action classes, watch webhooks, and check-ins that read the repository](0096-action-classes-watch-hooks-and-repository-check-ins.md)                       | accepted                                                      |
| 0097 | [A task's thread is drawn by the chat's own transcript and composer](0097-a-task-thread-is-drawn-by-the-chat.md)                                            | accepted                                                      |
| 0098 | [The Code app, the Routines and Traces pages, past chats and the bot's tool settings are removed](0098-remove-the-old-surfaces.md)                          | accepted                                                      |
| 0099 | [An artifact opens beside the conversation, and the URL names it](0099-an-artifact-opens-beside-the-conversation.md)                                        | accepted                                                      |
| 0101 | [T3 Code work goes to the owner's orchestrator thread](0101-t3-code-work-goes-to-the-orchestrator-thread.md)                                                | accepted (see 0113, 0114)                                     |
| 0102 | [The Claude subscription harness and the Amp worker are removed](0102-remove-claude-and-amp.md)                                                             | accepted                                                      |
| 0103 | [No fallback bot; the owner picks a default bot](0103-no-fallback-bot-the-owner-picks-a-default.md)                                                         | accepted                                                      |
| 0104 | [Keyboard triage in chat and on Home](0104-keyboard-triage.md)                                                                                              | accepted                                                      |
| 0105 | [Every task has one page, and deleting it undoes instead of asking](0105-every-task-has-one-page-and-delete-undoes.md)                                      | accepted                                                      |
| 0106 | [Pages come back as they were left](0106-pages-come-back-as-they-were-left.md)                                                                              | accepted                                                      |
| 0107 | [A steer gets its own answer, and the open chat is searchable](0107-a-steer-gets-its-own-answer.md)                                                         | accepted                                                      |
| 0108 | [One header, one dialog frame, and Back closes what is open](0108-one-shell-for-every-page.md)                                                              | accepted                                                      |
| 0109 | [Outtrue lints the UI, with a shrink-only baseline](0109-outtrue-ui-lint.md)                                                                                | accepted                                                      |
| 0110 | [A routine carries its own allowed tools, approved by the owner's own click](0110-a-routine-carries-its-own-allowed-tools.md)                               | accepted                                                      |
| 0111 | [Auto-review judges scheduled runs too](0111-auto-review-judges-scheduled-runs.md)                                                                          | accepted                                                      |
| 0112 | [A red check means a broken change](0112-a-red-check-means-a-broken-change.md)                                                                              | accepted                                                      |
| 0113 | [A coding result is checked against GitHub, and every hand-off ends](0113-a-coding-result-is-checked-against-github.md)                                     | accepted (see 0114, 0158)                                     |
| 0114 | [Coding work can run in the sandbox, as one checked conversation](0114-coding-work-can-run-in-the-sandbox.md)                                               | accepted                                                      |
| 0115 | [Logs export over OTLP, set up in Settings or the standard env](0115-logs-export-over-otlp-from-settings.md)                                                | accepted                                                      |
| 0116 | [A suggestion comes from one new owner message, read once](0116-a-suggestion-comes-from-one-new-owner-message.md)                                           | accepted                                                      |
| 0117 | [A task's thread streams, a stopped reply is not a result, and a task reports once](0117-a-task-thread-streams-and-reports-once.md)                         | accepted (see 0157)                                           |
| 0118 | [Web tools are direct](0118-web-tools-are-direct.md)                                                                                                        | accepted                                                      |
| 0119 | [The app sorts its own errors and asks for fixes](0119-self-heal.md)                                                                                        | accepted                                                      |
| 0120 | [A bot may use the owner's own Chrome](0120-a-bot-may-use-the-owners-own-chrome.md)                                                                         | accepted                                                      |
| 0121 | [Logins are copied one way, into the shared browser](0121-logins-are-copied-one-way-into-the-shared-browser.md)                                             | accepted                                                      |
| 0122 | [A plugin gives to slots, and a slot's owner reads it](0122-a-plugin-gives-to-slots.md)                                                                     | accepted                                                      |
| 0123 | [A plugin has a page half](0123-a-plugin-has-a-page-half.md)                                                                                                | accepted                                                      |
| 0124 | [A plugin is one folder](0124-a-plugin-is-one-folder.md)                                                                                                    | accepted                                                      |
| 0125 | [The owner can add plugins at run time](0125-the-owner-can-add-plugins-at-run-time.md)                                                                      | accepted                                                      |
| 0126 | [A bot can write a plugin, and the owner reads the diff](0126-a-bot-can-write-a-plugin-and-the-owner-reads-the-diff.md)                                     | accepted (see 0131)                                           |
| 0127 | [An owner plugin can give bots tools](0127-an-owner-plugin-can-give-bots-tools.md)                                                                          | accepted                                                      |
| 0128 | [An owner plugin has a small store](0128-an-owner-plugin-has-a-small-store.md)                                                                              | accepted (see 0138)                                           |
| 0129 | [An owner plugin cannot take the app down](0129-an-owner-plugin-cannot-take-the-app-down.md)                                                                | accepted                                                      |
| 0130 | [One error screen, which can hand a crash to T3 Code](0130-one-error-screen-can-hand-a-crash-to-t3-code.md)                                                 | accepted                                                      |
| 0131 | [A plugin a bot writes runs at once](0131-a-plugin-a-bot-writes-runs-at-once.md)                                                                            | accepted                                                      |
| 0132 | [An owner plugin listens and runs on a timer](0132-an-owner-plugin-listens-and-runs-on-a-timer.md)                                                          | accepted                                                      |
| 0133 | [Plugins plug into the chat and a bot's settings](0133-plugins-plug-into-the-chat-and-a-bots-settings.md)                                                   | accepted                                                      |
| 0134 | [An owner page takes the place of a built-in one](0134-an-owner-page-takes-the-place-of-a-built-in-one.md)                                                  | accepted                                                      |
| 0135 | [A built-in plugin is rebuilt at run time from its source](0135-a-built-in-plugin-is-rebuilt-at-run-time.md)                                                | accepted                                                      |
| 0136 | [A built-in's server half is swapped while the app runs](0136-a-built-ins-server-half-is-swapped-while-the-app-runs.md)                                     | accepted                                                      |
| 0137 | [The model layer is groot's AI package](0137-the-model-layer-is-groots-ai-package.md)                                                                       | accepted                                                      |
| 0138 | [An owner plugin can be deleted, with everything it left](0138-an-owner-plugin-can-be-deleted.md)                                                           | accepted                                                      |
| 0139 | [A feature is a plugin, and a service others depend on stays in the core](0139-a-feature-is-a-plugin-and-a-service-stays-in-the-core.md)                    | accepted                                                      |
| 0140 | [A plugin can put a control in the chat composer](0140-a-plugin-can-put-a-control-in-the-chat-composer.md)                                                  | accepted                                                      |
| 0141 | [A plugin change can be undone](0141-a-plugin-change-can-be-undone.md)                                                                                      | accepted                                                      |
| 0142 | [A plugin defines its own notifications](0142-a-plugin-defines-its-own-notifications.md)                                                                    | accepted                                                      |
| 0143 | [A plugin keeps its own shared code](0143-a-plugin-keeps-its-own-shared-code.md)                                                                            | accepted                                                      |
| 0144 | [The autonomy dial also sets the trust ceiling of the bot's own chat](0144-the-autonomy-dial-also-sets-the-chats-trust.md)                                  | accepted                                                      |
| 0145 | [The ADR index is generated](0145-the-adr-index-is-generated.md)                                                                                            | accepted                                                      |
| 0146 | [A package imports only what its manifest declares](0146-a-package-imports-only-what-its-manifest-declares.md)                                              | accepted                                                      |
| 0147 | [A schema equals its type, both ways](0147-a-schema-equals-its-type.md)                                                                                     | accepted                                                      |
| 0148 | [The phone shows an unknown state as unknown](0148-the-phone-shows-an-unknown-state-as-unknown.md)                                                          | accepted                                                      |
| 0149 | [A status changes only through its machine](0149-a-status-changes-only-through-its-machine.md)                                                              | accepted                                                      |
| 0150 | [The core does not import a plugin](0150-the-core-does-not-import-a-plugin.md)                                                                              | accepted                                                      |
| 0151 | [The release writes the Android version](0151-the-release-writes-the-android-version.md)                                                                    | accepted                                                      |
| 0152 | [`All checks` gates the merge](0152-all-checks-gates-the-merge.md)                                                                                          | accepted                                                      |
| 0153 | [CI installs dependencies and Chromium from their registries, not the Actions cache](0153-ci-installs-from-the-registry.md)                                 | accepted                                                      |
| 0154 | [Tests runs four kinds of job side by side, not two parts in sequence](0154-tests-runs-four-kinds-of-job.md)                                                | accepted                                                      |
| 0155 | [Live voice calls run over GPT-Live in a self-contained `calls` plugin](0155-live-voice-calls-over-gpt-live.md)                                             | accepted                                                      |
| 0156 | [Deepgram's Voice Agent API is a second call provider, reached through a server relay](0156-deepgram-voice-agent-as-a-second-call-provider.md)              | accepted                                                      |
| 0157 | [Home flags only what stays stopped until the owner acts](0157-home-flags-only-what-waits-on-the-owner.md)                                                  | accepted (see 0158)                                           |
| 0158 | [A hand-off that timed out fails, and does not ask the owner](0158-a-hand-off-that-timed-out-does-not-ask-the-owner.md)                                     | accepted                                                      |
| 0159 | [Local voice calls run their speech models inside the app, with the bot as the only brain](0159-local-voice-calls-run-in-the-app.md)                        | accepted (see 0161)                                           |
| 0160 | [A voice call provider is one factory that owns everything about itself](0160-a-voice-provider-is-one-factory.md)                                           | accepted                                                      |
| 0161 | [Speech recognition is TinyASR, run as WebAssembly in a worker thread](0161-speech-recognition-is-tinyasr-in-a-worker.md)                                   | accepted                                                      |
