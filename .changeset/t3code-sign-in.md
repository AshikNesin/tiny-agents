---
"tiny-agents": minor
"@tiny-agents/t3code": minor
---

T3 Code has a **Sign in** button in Settings, Projects, Outside workers. It opens T3 Code's own approval page, and once you approve (with a pairing code from `t3 auth pairing create` if that browser is not signed in to T3 Code), the app saves the token and checks the connection. You no longer copy a token by hand. The 401 message and the token hint now point to Sign in.
