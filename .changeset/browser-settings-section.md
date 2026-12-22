---
"tiny-agents": minor
"@groot/web": minor
"@tiny-agents/chrome-extension": patch
---

Settings has one Browser section (`apps/web/src/client/components/BrowserSettings.tsx`). It holds the Browser switch and where the shared browser runs, which were in Features, plus the copied logins and My Chrome, which had a section of its own. Old `/settings/own-chrome` links, pairing links included, open the new section.
