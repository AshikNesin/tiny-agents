---
"tiny-agents": patch
---

More fixes from walking through the web app:

- Home and a task's page change to Needs you as soon as a task's bot asks a question, instead of staying on Working until a reload. The tasks plugin now hears `question.waiting` and `question.answered`.
- A task's waiting count counts each question the bot asked, so Home's row and the question card agree.
- Reopening a task drops the bot's earlier "ready to close", so Home no longer offers Close on it.
- Opening a watch's webhook dialog no longer replaces its URL. It says whether the watch has a URL and when it was made; only "Make a new URL" makes one, shown once to copy (`GET /tasks/:id/hook`).
- A task a schedule could not finish is titled `Schedule "…" went wrong`, and the notification settings say "Schedule messages" and "Schedule went wrong".
- A watch's own looks and webhook deliveries show in its thread as a quiet "Watch check" line, with what the webhook sent folded under it, not as messages you wrote.
- "Where code runs" shows only on an open task whose bot has a repository or that has run code.
- A code run link that leads nowhere says so in plain words.
- ⌘K lists bots as "Chat with …", so a bot named Home is told apart from the Home page.
- A step a bot ran through the tool catalog is named by the tool it ran, as its approval card names it.
- Text that still spoke of removed features now speaks of tasks, schedules, the autonomy dial and code runs: the empty Chats page, the sign-in page, deleting a task, Settings → MCP Assistants, a bot's Sharing, the vault's "Use in schedules", the models' "Code runs" role and the GitHub settings. An outside worker on the Projects page points to the fields below instead of to the page it is on.
