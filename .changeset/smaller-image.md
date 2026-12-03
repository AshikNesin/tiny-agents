---
"tiny-agents": patch
---

The Docker image installs only the server's packages and leaves out docs, tests and the web app's source maps, so it is about 420 MB smaller. `pnpm start` and the image run Node with `--max-semi-space-size=2 --optimize-for-size`, which cuts the memory peak at boot from about 300 MB to about 135 MB on Node 24.
