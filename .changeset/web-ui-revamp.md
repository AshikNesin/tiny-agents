---
"tiny-agents": minor
"@groot/shell": minor
"@groot/ui": minor
"@groot/jobs": minor
---

Redesign the web UI from first principles as a quiet, work-first workbench (documented in `docs/design/ui.md`).

- Monochrome theme tokens, 6px base radius, hairline dividers instead of card wrappers, and colour reserved for status (`apps/web/src/client/app.css`).
- Unified 48px page title bar (`packages/shell/src/components/layout/PageLayout.tsx`) and a single collapsible sidebar with app and settings modes (`apps/web/src/client/components/shell/AppSidebar.tsx`, `SettingsSidebar.tsx`), moving Skills, Memory, Connections and Vault into the settings navigation (`apps/web/src/client/pages/settings/sections.ts`).
- Restyled Home/Tasks, Chat transcripts and composer, Code threads, Artifacts, Library, Settings, Auth, and live tool views to match the minimal layout and density rules.
