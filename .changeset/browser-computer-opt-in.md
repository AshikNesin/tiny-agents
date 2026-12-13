---
"tiny-agents": patch
---

Browser, Computer and Terminal stay out of the way until you turn them on in Settings → Features: the sidebar, command palette and chat header show them only while their feature is on, and the chat's browser no longer starts while Browser is off. In Docker, the server's browser keeps its profiles in the `/data` volume, so it no longer fails with "EACCES: permission denied, mkdir './data/browser-profiles/shared'".
