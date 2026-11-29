---
"tiny-agents": patch
---

Claude models added through Cloudflare AI Gateway as `anthropic/<model>` now use the gateway's native Anthropic endpoint, so their prompts are cached instead of billed in full on every turn. Claude models on OpenRouter now send cache breakpoints too.
