---
"tiny-agents": patch
---

CI runs on GitHub's `ubuntu-latest` runners again. On the tiny-ci runners (8 GB), tsc and the runner itself ran out of memory, and no Tests run passed after 7 Dec. The Android app builds again: `LiveViewModel` lacked its `HIDE_GRACE_MS` constant. The endpoint-types test now fails with a clear message when tsc is killed, instead of reporting that no type errors were found.
