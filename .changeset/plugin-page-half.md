---
"tiny-agents": patch
"@groot/web": patch
"@tiny-agents/plugin": minor
---

A plugin can bring its own page and library link. Its page half is a `defineWebPlugin` object (`packages/plugin/src/web.ts`) listed in `apps/web/src/client/plugins.ts`, and it gives to the shell's slots in `apps/web/src/client/lib/web-slots.ts`. Skills, memory, connections, artifacts, computer and browser bring their link and page this way, and T3 Code and self-heal their settings section, so `App.tsx`, `nav.ts`, `sections.ts` and `SettingsPage.tsx` no longer name them (ADR 0123).
