---
"tiny-agents": patch
---

Adding, enabling or disabling a model account now rebuilds the bots' plugin toolsets, as saving a setting already did. Before, a Claude plan account added in Settings → Models left the Code toolset asking to turn on Sandbox until the server restarted. `openAgentRuntime` (`apps/web/src/server/api/bots/bots.runtime.ts`) listens through `onModelsChanged`.
