---
"tiny-agents": patch
"@groot/web": patch
"@tiny-agents/agent": patch
---

Text from an MCP server or a sandbox command can no longer close the fence that marks it as untrusted: every tool now wraps such text through one `fence` in `packages/agent/src/tool-text.ts`. A finished tool call redraws when a plugin that gives it a card arrives, through the new `useSlot` hook. The stream transport moved from `api/bots` to `api/streams`, so an owner plugin that imports `~/server/api/bots/bots.sse` must import `~/server/api/streams/streams.sse` instead; `~/client/components/ResizablePane` and `~/client/lib/xterm` left the plugin door for the artifacts and terminal plugins' own folders.
