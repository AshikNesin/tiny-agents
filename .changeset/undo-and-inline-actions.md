---
"tiny-agents": patch
"@groot/shell": patch
---

Fewer clicks and no dead ends in the web app:

- Deleting a memory page happens at once, and the "Deleted <page>" toast has an Undo button that restores it.
- Deleting a model or account that bots use goes straight to picking the replacement, instead of asking "Delete?" first and then asking again.
- A connection that needs sign-in has a Sign in button right on its row in Connections.
- "Settings → Features" in the headless-browser note and "Settings → Models" on the vault's app keys are links. Settings links also work when the sentence goes on after the section name.
- An artifact opened from the Artifacts library has an Open chat button that goes to its bot's chat.
- When the sign-in popup is blocked after adding a connection, one message says what to do: "Added. Finish sign-in on the connection page".
- `Section` (`@groot/shell`) takes any React node as its description.
