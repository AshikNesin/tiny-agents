---
"tiny-agents": minor
---

Coding work no longer depends on T3 Code alone. `code_start` takes `where: "sandbox"` for a small, contained change, and goes to the sandbox on its own when T3 Code is not set up, unreachable or refuses the work; the reply then says "Ran in the sandbox: T3 Code was …". The owner is asked once ("code in the sandbox on owner/repo"), so a scheduled routine cannot start one. tiny-agents prepares a worktree under `~/Code/.runs/`, lets the bot work there in its own conversation (exec and the file tools run without asking there, for 30 minutes at most), runs the repository's check itself, sends a failing check back up to twice, then commits, pushes and opens the pull request (a draft when the check failed or there is none). GitHub's CI is read as for T3 Code, and the worktree is removed once the pull request is merged or closed. The hand-off card says where the work ran.
