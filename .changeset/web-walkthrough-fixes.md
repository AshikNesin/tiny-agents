---
"tiny-agents": patch
---

Fixes from a walk through the web app as a new owner would use it:

- On a phone, a task's page keeps its title readable; its controls wrap onto their own line instead of squeezing the title to a few letters.
- The bot the app makes for your first handed-over task shows in the sidebar and in "Who takes it" right away, without a reload.
- Deleting a schedule closes its "went wrong" task, so Home stops saying it needs you.
- A Run now that fails shows the failed run and its warning on the Scheduled tab at once. The schedule editor and its messages say "schedule", like the tab and its button.
- Settings → Features marks "Your VM" as where the sandbox runs before a place was ever picked, instead of showing no choice and an error.
- A watch's webhook URL has a Copy button and says it is shown only once.
- Home's summary says "1 needs you".
- A question on Home says to open the task to reply, since Home has no reply box.
- A task's reply box names its + button "Add files", as it offers no mentions there.
- A task a schedule started links to the Scheduled tab, and ⌘K offers "Scheduled".
- Settings → People no longer says guests can use Code.
- A task that went wrong no longer leaves an empty row under it on Home.
- Home keeps the open tab and the picked bot in the address, so Back and a reload return to them.
- On a coding thread, Escape leaves the reply box and then stops the working agent, as its hint says.
- A schedule's run card in a bot's chat and its push link say "Open schedules".
- The faux test model reaches artifacts, past chats and Code through call_tool, so its /artifact, /recall and /code commands work again.
