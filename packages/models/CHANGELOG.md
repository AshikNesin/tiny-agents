# @tiny-agents/models

## 0.4.1

### Patch Changes

- [#909](https://github.com/AshikNesin/tiny-agents/pull/909) [`80c3382`](https://github.com/AshikNesin/tiny-agents/commit/80c3382932d9764e9fed8b1787382b134939df61) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Recover from strict OpenAI-compatible provider errors when a model tries to call a cataloged tool directly instead of via `call_tool`/`codemode`, and strip unsupported `reasoning_content` / `reasoning` / `reasoning_text` properties from replayed assistant messages (`packages/models/src/openai-compat.ts`, `packages/models/src/discovery.ts`, `packages/agent/src/context-trim.ts`, `packages/agent/src/tools-primitive.ts`, `packages/agent/src/runtime.ts`).

## 0.4.0

### Minor Changes

- [#836](https://github.com/AshikNesin/tiny-agents/pull/836) [`d46b200`](https://github.com/AshikNesin/tiny-agents/commit/d46b2002fdfe09ac61aa33ee4a98f1b0c5934a1c) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Coding work is now only handed to T3 Code; the Code page, projects, pull requests, reviews and the GitHub settings are removed. A bot's `code_start` sends one request to your T3 Code orchestrator thread, which chooses the project, the branch, the pull request and the merge, and the result comes back to the chat, task or routine that asked as "Reply from T3 Code". Set the server, the sign-in and the orchestrator thread in Settings, T3 Code. Bots that were tied to a project become ordinary bots. The request text lives in `packages/t3code/src/index.ts`. Existing code projects, their threads, pull request and review records are deleted by the upgrade; the vault keeps any GitHub credentials. The sign-in to T3 Code now renews itself when T3 Code gives a refresh token, and otherwise asks you to sign in again three days before it ends. The prompt's "Today is" line now uses the same default time zone as routines when no time zone is set, instead of the server's.

- [#835](https://github.com/AshikNesin/tiny-agents/pull/835) [`ae397f5`](https://github.com/AshikNesin/tiny-agents/commit/ae397f53a522e0b95c1b1bfaf724970330b4c901) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Claude subscription support and the Amp worker are gone. Bots no longer answer on a Claude Pro or Max plan: the Claude plan account kind, its card in Settings, Models, and the Claude worker on the sandbox are removed, and bots answer through pi on a provider account. The Code page no longer offers Claude Code or Amp as coding agents; code runs in T3 Code or Native. Existing data is moved by `apps/web/drizzle/0061_remove_claude_and_amp.sql`: a bot on a Claude plan model has no model and answers on the default one, a project whose default agent was Claude Code or Amp gets Native, the saved Amp token and each project's Amp project are deleted, and old Claude Code and Amp threads still list but say their coding agent is not connected. The `PLUGINS` variable is no longer read. ADR 0102 records the decision.

## 0.3.0

### Minor Changes

- [#786](https://github.com/AshikNesin/tiny-agents/pull/786) [`b006df4`](https://github.com/AshikNesin/tiny-agents/commit/b006df458729cc490560a120f222ee909f47756b) Thanks [@AshikNesin](https://github.com/AshikNesin)! - A custom LLM gateway connects from its URL and key alone (ADR 0085). Add models opens on "Detect automatically": the server finds an OpenAI-compatible or Anthropic model list and stores the kind and base URL it found (`detectEndpoint`, `packages/models/src/discovery.ts`). A custom endpoint follows its list (`discovery: "follow"`): every model it lists is added, and each refresh adds new ones. A model's context window, output limit, image input and reasoning are read from the gateway's `/models` answer, and a catalog model behind a gateway prefix (`team/claude-haiku-4-5`) is recognised.

## 0.2.0

### Minor Changes

- [#509](https://github.com/AshikNesin/tiny-agents/pull/509) [`7c34436`](https://github.com/AshikNesin/tiny-agents/commit/7c3443651e369eb579b5aa32c30ff7d90a7e4b45) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Code has a third agent, Native, built on the same runtime the chat bots use. It needs a sandbox and a model that runs on pi, and no other setup. A Native thread reads, writes and edits files and runs commands in its working directory on the sandbox, asks before it changes anything unless its permission mode says otherwise, takes a steer or a queued message while it works, and can be stopped, forked, compacted and continued after an error. Settings → Models has a new default, New Code threads, for the model a Native thread starts on.
  
  For developers: `AgentRuntime` gains `cwd` on a conversation's config, `fork`, `compact` and `continueReply`; `@tiny-agents/agent` exports `createCodingToolkit` and `codingSelection`; `@tiny-agents/code/server` exports `createPiHarness` and its `PiPort`; the model catalog has a `code_default` role; and a sandbox `exec` takes an abort `signal`.

### Patch Changes

- [`e88ecdd`](https://github.com/AshikNesin/tiny-agents/commit/e88ecdd64efc79d8f82b504332b61c3cffd29aa6) Thanks [@ampagent](https://github.com/ampagent)! - Model endpoint probes need step-up, and the private-network ban now holds on the model-call transport. `POST /models/discover` and `POST /models/test` take the same connection payload as the routes that save it, so a stolen session could probe internal hosts with a caller-chosen `allowPrivateNetwork`; both now require the vault's step-up like their siblings, and the settings dialogs prompt for it. A model call no longer trusts the one-shot DNS check made before it: the transport follows redirects itself, resolving each hop against the private-address ban, so an endpoint that redirects to `169.254.169.254` (or a DNS-rebinding host) is refused unless the account allows a private endpoint.
  
  MCP OAuth callbacks are single-use, short-lived and bound to the owner who started them. The `state` parameter now carries the issuing user and a timestamp inside the sealed blob, is cleared after any completion attempt (success or failure), expires after ten minutes, and the public callback is rate-limited; a callback carrying a session that isn't the one that started the sign-in is refused.
- Updated dependencies [[`54143fb`](https://github.com/AshikNesin/tiny-agents/commit/54143fbd55708fab2684c0f8041189b3e29307df), [`566e80d`](https://github.com/AshikNesin/tiny-agents/commit/566e80df2f2d2ba9ad59d812d5f56170aafd6347), [`dadbaf1`](https://github.com/AshikNesin/tiny-agents/commit/dadbaf1810244339d908e356695882f03b0497f8), [`e511da5`](https://github.com/AshikNesin/tiny-agents/commit/e511da53df9f14db7849c0cdf861c34e2689baac)]:
  - @tiny-agents/claude-worker@0.5.0

## 0.1.2

### Patch Changes

- [#483](https://github.com/AshikNesin/tiny-agents/pull/483) [`20f32d8`](https://github.com/AshikNesin/tiny-agents/commit/20f32d8bc1f3b1c3f4cf6fd4899ce6f9092b2cc8) Thanks [@AshikNesin](https://github.com/AshikNesin)! - Runs on pi-durable, pi-ai and chord 1.6.0. Chat streams render from the conversation view instead of the removed event stream, and a reply that a crash or the restart limit cut off says so in words.

## 0.1.1

### Patch Changes

- Updated dependencies [[`371f074`](https://github.com/AshikNesin/tiny-agents/commit/371f074ef88bdc69d67e8ba9de5472643b6583ac)]:
  - @tiny-agents/claude-worker@0.4.4

## 0.1.0

### Minor Changes

- [#270](https://github.com/AshikNesin/tiny-agents/pull/270) [`02f4b87`](https://github.com/AshikNesin/tiny-agents/commit/02f4b87e62bb73aad5c82b27aabcb699c8579b01) Thanks [@AshikNesin](https://github.com/AshikNesin)! - New package `@tiny-agents/models`: provider accounts and their models, on pi-ai only (rewrite step 3.3, no behavior change).
  
  - **Moved:** provider kinds and templates, discovery, test calls, `buildProviders` and the Model catalog (`ModelCatalog`, `createModelCatalog`) leave `@tiny-agents/agent` for `@tiny-agents/models`, with the model types they use (`CatalogModel`, `ProviderKind`, `ProviderStatus`, `ProviderSummary`, `ModelRole`, `ModelRoute`, `ModelUnavailableReason`, `AgentEngineKind`).
  - **Boundary:** the package imports neither pi-durable nor `@tiny-agents/agent`; lint R11 fails the build if it does.
  - **`@tiny-agents/agent`:** depends on `@tiny-agents/models`, and its root still exports every name it exported before, re-exported from `@tiny-agents/models` and marked `@deprecated`. Import them from `@tiny-agents/models` instead.

### Patch Changes

- Updated dependencies [[`393dd71`](https://github.com/AshikNesin/tiny-agents/commit/393dd71934f643d83303f57467f54e90318a9b76), [`b5dcf5d`](https://github.com/AshikNesin/tiny-agents/commit/b5dcf5df004bd1294a853ee120c5e0032dc55f78)]:
  - @tiny-agents/claude-worker@0.4.3
