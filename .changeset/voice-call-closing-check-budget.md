---
"tiny-agents": patch
---

Give the voice call's closing check a workable time budget. It ran with a 2-second limit against the bot's own chat model, so the check routinely timed out at hang-up and the "Not passed to the bot" line never reached the call summary. It now gets 10 seconds (nothing on the call waits on it), and the call's ended event is broadcast before the check runs so a slow model can't delay call teardown.
