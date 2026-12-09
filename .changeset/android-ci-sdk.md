---
"tiny-agents": patch
---

The Android CI job and the APK release job install the Android SDK themselves (`.github/actions/android-sdk`). They have failed with "SDK location not found" since the workflows moved to the tiny-ci runners, which have no SDK.
