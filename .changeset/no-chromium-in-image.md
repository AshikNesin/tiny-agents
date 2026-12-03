---
"tiny-agents": minor
---

The Railpack image no longer installs Chromium. Browser runs it on the sandbox VM, so most servers never used it. To run Browser on the server with no sandbox, set `RAILPACK_DEPLOY_APT_PACKAGES=chromium` in the build environment. The "no browser" hint now says so.
