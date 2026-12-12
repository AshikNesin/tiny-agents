---
"tiny-agents": minor
---

An Artifacts page (`/artifacts`, `apps/web/src/client/pages/artifacts/Artifacts.tsx`) lists every bot's artifacts, newest change first, with search and a bot filter, and opens one in the artifact panel beside the list. It reads `GET /api/v1/artifacts`, which is owner-only.
