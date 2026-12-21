# ADR 0118: Web tools are direct

- Status: **accepted** (amends [0080](0080-frozen-tool-surface-and-universal-codemode.md): `web` moves from cataloged to direct)
- Date: 2026-12-21

## Context

ADR 0080 cataloged every non-core built-in toolkit, `web` included, so
`web_search`, `web_fetch` and `http_request` were left out of
`request.tools` and reached only through `call_tool` or `codemode`.

Models call `web_search` directly far more than any other cataloged
tool: it is the name they are trained on, and some (gpt-oss among them)
ship it as a built-in. Strict OpenAI-compatible providers such as Groq
check each tool call against `request.tools` and fail the whole turn
with `tool call validation failed: attempted to call tool 'web_search'
which was not in request.tools`. A production task thread failed this
way on every turn. The corrective retries of #909 tell the model to use
`call_tool`, but a model that keeps calling `web_search` still fails
after the last retry.

## Decision

The `web` toolkit is direct: its tools are in `request.tools` whenever
the bot has them. Every other built-in toolkit and every MCP connection
stays cataloged as ADR 0080 decided.

## Consequences

- A direct `web_search` call is valid on every provider, so the
  validation loop cannot start for web tools.
- `tools[]` grows by three schemas. It is still frozen for the whole
  conversation, so prompt caching is unchanged.
- The corrective retry in `packages/models/src/openai-compat.ts` stays
  for the other cataloged tools.

## Alternatives considered

- **Promote a hidden tool into `request.tools` when a provider rejects a
  direct call to it.** The tool list would then change mid-conversation,
  breaking the frozen surface and the prompt cache ADR 0080 relies on.
- **More retries or stronger wording.** Models that insist on
  `web_search` ignore it; the turn still fails.
