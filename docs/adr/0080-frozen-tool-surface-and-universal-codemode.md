# ADR 0080: Frozen tool surface, durable universal codemode, and cache-safe discovery

- Status: **accepted** (amends [0004](0004-every-bot-has-every-toolkit.md), [0078](0078-tiered-sandbox-proxy-secrets-and-event-driven-tools.md); amended by [0118](0118-web-tools-are-direct.md))
- Date: 2026-12-11

## Context

`tiny-agents` previously combined direct tool schemas (around 30 built-in tools
plus small MCP servers under `MCP_DEFER_CHARS`) with a mutating `tool_search`
extension (`createToolSearchCapability` in `packages/agent/src/capabilities.ts`)
that loaded deferred toolkits and large MCP servers mid-conversation via
`control: { addTools }`. Meanwhile, `packages/agent/src/toolkits/sandbox.ts`
shipped a separate, non-durable QuickJS `codemode` tool that could only call
sandbox primitives (`__sandbox`), not other toolkits or MCP connections.

That design had four structural costs:

1. **Prompt-cache invalidation on tool discovery:** Providers prefix-cache in
   the order `tools → system → messages`. Calling `tool_search` appended tools
   to `modelTools`, mutating `tools[]` at byte 0 and invalidating the cached
   conversation prefix on every discovery turn.
2. **Baseline schema bloat:** Every bot still sent dozens of built-in schemas
   and small MCP servers on every turn even when a conversation never touched
   them.
3. **Fragmented Code Mode:** Multi-step orchestration across built-in toolkits
   and MCP servers could not run inside QuickJS, forcing raw intermediate
   payloads through the model context.
4. **Noisy MCP approvals and unbounded MCP output:** `createMcpCapability`
   parsed `readOnlyHint` and `destructiveHint` from MCP tool annotations but
   dropped `readOnly` when constructing `Capability.tools`, forcing approval
   prompts on safe MCP reads. MCP responses also bypassed truncation and
   untrusted-data fencing.

## Decision

1. **Freeze `tools[]` per session (zero mid-session mutation):**
   Retire `createToolSearchCapability`, `TOOL_SEARCH_CAPABILITY`,
   `TOOL_SEARCH_TOOLKIT`, `deferred?: boolean`, and `MCP_DEFER_CHARS`. Never
   mutate `modelTools` during a conversation.

2. **One automatic `tools` capability (`TOOLS_CAPABILITY = "tools"`):**
   `AgentRuntime.open` installs `createToolsCapability` automatically (in place
   of `tool-search`), backed by a shared `@earendil-works/pi-codemode`
   `CodemodeSandbox` closed on `runtime.close()`. It exposes three cache-safe
   primitives to the model:
   - **`codemode`:** `@earendil-works/pi-durable/codemode`'s durable QuickJS
     runner with deterministic journal replay (`CodemodeJournalDoc`), persistent
     per-conversation `store()`/`load()` (`CodemodeStoreDoc`), and in-script
     `searchTools()`, `describeTool()`, and `describeNamespace()`. Every nested
     call executes via `api.executeTool` through `ToolGate`.
   - **`find_tools`:** Non-mutating BM25/keyword search over all enabled
     callable tools (`api.agent(context).callable`). Returns compact TypeScript
     declarations (`renderToolSample`) inline for up to 3 strong matches so the
     model can invoke them immediately without a separate describe round-trip,
     plus namespace siblings.
   - **`call_tool`:** Forgiving single-shot JSON bridge (`name` or `tool` alias,
     omitted `arguments` defaulting to `{}`, MCP/namespace normalization, and
     self-correcting error messages with exact candidate suggestions) executing
     via `api.executeTool` through `ToolGate`.

   Both `codemode` and `call_tool` are `allowByDefault: true` (and `find_tools`
   is `readOnly: true`) because they perform no side effects themselves; every
   nested tool call enforces the target tool's own `ToolGate` policy,
   owner-only check, approval card, hooks, and secret redaction. The card for
   a `call_tool` call names the target tool, and its "Always allow" grants the
   target tool, which is the name the gate checks (`gatedCall` in
   `packages/agent/src/wire.ts`). The card for a `codemode` call that waits
   on a nested call does the same: the chat row carries the nested tool's name
   as `gated`, and "Always allow" grants that tool and nothing else in the
   script.

3. **Direct vs. cataloged (`callers: ["tools"]`) split with namespaces:**
   - `defineToolkit` always attaches `Extension.namespace` (`{ name: id,
     description }`) and accepts `cataloged?: boolean`, which sets
     `callers: ["tools"]` on its tool registrations.
   - **Direct (`tools[]`):** `sandbox` (`exec`, `process`, `read_file`,
     `edit_file`, `write_file`; the hand-rolled sandbox `codemode` and
     `sandbox-codemode.ts` are deleted), `coding`, `questions`, `vision` (for
     non-vision models), and `tools` (`codemode`, `find_tools`, `call_tool`).
   - **Cataloged (`callers: ["tools"]`):** All other built-in toolkits (`tasks`,
     `routines`, `artifacts`, `memory`, `past-chats`, `bots`, `web`, `skills`,
     `browser`, `computer`, `code`, `project`, `vault`, `attachments`,
     `self-improve`, `bot-builder`) and **every MCP connection**.
   - External harnesses (`packages/agent/src/harness-host.ts`) exclude the
     pi-only `tools` capability primitives (`codemode`, `find_tools`,
     `call_tool`) and continue exposing admitted tools over their own bridge.

4. **Risk-tiered MCP defaults and output hygiene:**
   - `createMcpCapability` propagates `readOnly: true` whenever
     `tool.readOnly && !tool.destructive`, allowing safe MCP reads without
     approval fatigue while keeping mutations gated.
   - MCP text outputs pass through middle-out truncation (`30,000` char cap
     with omitted character count) and `<untrusted_tool_output tool="...">`
     fencing before returning to the model or `codemode`.

## Consequences

- `tools[]` stays byte-stable for the entire conversation, preserving provider
  prompt caches even as the bot discovers and uses dozens of built-in and MCP
  tools.
- Multi-step workflows across tasks, memory, web, vault, and MCP servers run
  inside durable QuickJS `codemode` without flooding context with intermediate
  payloads, while models that prefer single-shot calls can use
  `find_tools` + `call_tool`.
- All retired `tool_search`, `deferred`, `MCP_DEFER_CHARS`, and sandbox-only
  `codemode` code is deleted per [ADR 0050](0050-retired-modules-stay-gone.md).
