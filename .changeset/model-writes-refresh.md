---
"tiny-agents": patch
---

Every write in `useModelMutations` and the account check (`refresh`) in `useModelDiscovery` (`apps/web/src/client/queries/models.ts`) now re-reads the model settings and the bots store's model list (`loadModels`) itself when it succeeds, so `ModelsSettings` no longer threads an `onChanged`, `onAdded` or `onSaved` callback through `AccountCard`, `DefaultModels`, `AddModelsDialog`, `EditConnectionDialog` and `GatewayCustomProvidersDialog`. The writes that carry a key still go through `useSecretMutation` (`queries/resource.ts`), which now takes an `onSuccess` that is not given the answer. `useModelSettings` takes no argument and its read no longer reloads the bots' model list as a side effect; opening Settings → Models leaves that list to the app shell's load and the `models.changed` event.
