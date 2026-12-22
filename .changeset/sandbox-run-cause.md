---
"tiny-agents": patch
---

A sandbox coding run that ends because the model failed now says so: its report reads "The model failed: …" where it used to say only that no files changed (`handoffs.sandbox.ts`). Notifications about sandbox coding work now say "The sandbox finished…", "The sandbox could not finish…" and "The sandbox needs you…"; they used to name T3 Code for every run (`codeUpdate` in `notifications.events.ts`).
