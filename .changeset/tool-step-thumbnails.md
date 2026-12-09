---
"tiny-agents": minor
---

Bot chat steps that took a screenshot now show a small thumbnail, on the quiet tool line and in the step list. The image comes from a new `GET /bots/:id/tool-images/:callId` page route (and the past-chat one), so chat messages carry only an `image` flag. The Android app now shows the same quiet tool line with a live timer and the thumbnails.
