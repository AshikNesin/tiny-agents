---
"tiny-agents": patch
---

A scheduled run stays quiet when the bot answers "Nothing new." in its own words, the same as a watch does. Before, only the exact text `NOTHING_NEW` was quiet and anything else was posted to the chat and pushed. One reader, `isNothingNew` in `shared/checkin.ts`, now serves both.
