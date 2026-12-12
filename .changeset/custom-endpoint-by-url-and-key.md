---
"tiny-agents": minor
"@tiny-agents/models": minor
---

A custom LLM gateway connects from its URL and key alone (ADR 0083). Add models opens on "Detect automatically": the server finds an OpenAI-compatible or Anthropic model list and stores the kind and base URL it found (`detectEndpoint`, `packages/models/src/discovery.ts`). A custom endpoint follows its list (`discovery: "follow"`): every model it lists is added, and each refresh adds new ones. A model's context window, output limit, image input and reasoning are read from the gateway's `/models` answer, and a catalog model behind a gateway prefix (`team/claude-haiku-4-5`) is recognised.
