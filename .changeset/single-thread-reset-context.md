---
"tiny-agents": patch
"@tiny-agents/agent": patch
---

Replace the chat header's New chat and Past chats controls with a single continuous thread per bot and an in-place Reset context action (plus `/clear` in the composer). Resetting context appends a native `pi.reset` boundary rendered as a `Context reset` divider with timestamp in the transcript, starts fresh model context while keeping prior history visible above, and clears `per_conversation` vault grants and YOLO mode.
