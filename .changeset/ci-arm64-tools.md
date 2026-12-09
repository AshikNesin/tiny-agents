---
"tiny-agents": patch
---

CI's setup installs the arm64 builds of ripgrep and gitleaks on arm64 runners (the Mac mini's Linux VMs), each checked against its own pinned sha256, rather than the x86_64 builds, which could not run there.
