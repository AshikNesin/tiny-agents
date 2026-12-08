---
"tiny-agents": patch
---

Each Settings feature switch is now declared once, in `SWITCHES` in `apps/web/src/server/api/options/features.ts`: its title, description, the switch it needs and what flipping it restarts. `featureOn` and `setFeature` read the switch it needs, so the rule that Computer needs Sandbox is written once, and the refusal now reads "Computer needs Sandbox. Turn on Sandbox first." The toggle route in `options.routes.ts` restarts what the switch declares, so turning Computer on or off no longer closes the bots' browser sessions, and turning Browser on or off no longer closes their desktops. `GET /features` adds `switches`, and `FeatureSettings` draws its cards from it instead of its own table. The `features` map is unchanged.
