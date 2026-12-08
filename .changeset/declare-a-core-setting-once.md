---
"tiny-agents": patch
---

A core setting is now declared once, in `OPTIONS` in `apps/web/src/server/api/options/options.ts`: its env name, sealing and check as before, plus its label, hint, placeholder, the Settings card it belongs to (`feature`) and what saving it restarts (`restarts`). The save route in `options.routes.ts` restarts what the setting declares instead of guessing from its name, so a setting whose name does not start with `browser` or `computer` can still restart the browser or the desktop. `GET /options` sends the label, hint, placeholder and card of each core setting in a new `core` field of `OptionView` (`apps/web/src/shared/api/options.ts`), and Settings draws them from there; the client's own copy of the labels and of each card's keys is gone.
