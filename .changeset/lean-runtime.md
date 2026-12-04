---
"tiny-agents": patch
---

The Docker image leaves out Voice's Vulkan GPU library (about 42 MB). Voice runs on the CPU, so it works the same. The server loads `undici` only when a pinned web or model request first runs, which cuts about 2 MB from idle memory.
