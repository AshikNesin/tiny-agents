---
"tiny-agents": patch
---

The sandbox and coding toolkits, the Code toolkits, the terminal, Code projects' GitHub calls, the browser places and the Claude plan engine now show the chosen sandbox place's setup hint, from `sandboxSetupHint` in `apps/web/src/server/api/sandbox/sandbox-host.ts`, instead of each writing "Turn on Sandbox and set its host". With exe.dev or Instabox chosen and no token or key saved, the bot dialog no longer lists the sandbox, coding and Code tools as ready: they show the place's hint, and the terminal and Claude plan engine report the sandbox as not set up. `createSandboxToolkit` and `createCodingToolkit` (`packages/agent`), `createTerminalService` (`packages/sandbox`) take a `setupHint` option, and `workerlessLocator` (`packages/claude-code`) takes one too. Without one they say "Set up the sandbox in Settings → Features.", as the terminal page and Claude plan card now do.
