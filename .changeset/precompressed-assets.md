---
"tiny-agents": patch
---

The build writes brotli and gzip copies of the web app files, and the server sends them to browsers that accept them. The first page load drops from about 4.8 MB to about 1.0 MB.
