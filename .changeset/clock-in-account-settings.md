---
"tiny-agents": patch
"@groot/web": patch
---

Move the Clock settings group (`OptionFields feature="clock"`) from Settings → Features (`apps/web/src/client/components/FeatureSettings.tsx`) to Settings → Account (`AccountClock` in `apps/web/src/client/pages/settings/SettingsPage.tsx`), shown only to the owner so guests never fetch owner options. Settings → Features now holds only feature toggles, and the `time zone` and `clock` command keywords move to Account (`apps/web/src/client/pages/settings/sections.ts`).
