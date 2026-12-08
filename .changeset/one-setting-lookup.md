---
"tiny-agents": patch
---

`settingDef` in `apps/web/src/server/api/options/place-settings.ts` is now the one lookup for any setting key, core or place: the options save route asks it once for the key's definition and restarts, and `resealSettings` hands it to `resealOptions`, so `scripts/secrets-rotate.ts` no longer passes the place settings in. The boot check that refuses two places declaring one setting is `checkPlaceSettings`, and the settings store's view of a place is `SettingsOwner`, so `SettingsPlace` names only the spec `settingsPlace` takes in `packages/sandbox/src/place.ts`. Behaviour is unchanged.
