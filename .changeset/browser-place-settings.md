---
"tiny-agents": minor
---

Settings → Features → Browser now has "Where it runs": Automatic, this server, a CDP URL or the sandbox. Choosing a CDP URL asks for the URL and an optional token, which is sealed like other keys. `BROWSER_PROVIDER`, `BROWSER_CDP_URL` and `BROWSER_CDP_TOKEN` still win when set. A browser place declares its fields in `options`, as a sandbox place does.
