---
"tiny-agents": patch
---

A plugin now declares the rules for a kind of model account (`providerKinds`, typed by `ProviderKindRules` in `packages/models/src/discovery.ts`): no endpoint or key, one account only, a fallback model, max turns, and listing its models. The models API reads those rules instead of checking for the Claude plan by name, while the Settings client still shows the Claude plan's fields by kind; the claude-code plugin declares the rules for the Claude plan. Claude plan accounts behave as before; a few error messages now read "The Claude plan account takes no key.", "This account has no fallback." and "This account has no max turns."
