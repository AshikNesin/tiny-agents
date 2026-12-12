---
"tiny-agents": patch
---

Signing in to T3 Code no longer fails with "Finish the sign-in in the browser that started it". The page T3 Code sends back to arrives from another site, so the browser leaves out the login cookie. The sign-in is now recognised by its one-time code, as Connections' sign-in already was.
