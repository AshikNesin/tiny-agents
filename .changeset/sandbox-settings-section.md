---
"tiny-agents": minor
"@groot/web": minor
"@tiny-agents/agent": patch
"@tiny-agents/sandbox": patch
---

Settings has a Sandbox section (`apps/web/src/client/components/SandboxSettings.tsx`) under Bots. It holds the Sandbox switch, where the sandbox runs, its SSH key and outbound allowlist, and the Computer switch and desktop options, which moved out of Features. In-app links and setup hints for Sandbox, Terminal and Computer now point to `Settings → Sandbox` (`/settings/sandbox`).
