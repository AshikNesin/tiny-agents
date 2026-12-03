---
"tiny-agents": patch
---

The Docker image installs only the server's packages and leaves out docs, tests and the web app's source maps. Its packages drop from about 793 MB to 422 MB. `pnpm start` and the image run Node with flags that lower the memory peak at boot; see "Small instances" in `docs/guides/deploy.md`.
