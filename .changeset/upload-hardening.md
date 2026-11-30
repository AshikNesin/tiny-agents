---
"tiny-agents": patch
---

Upload hardening for four crafted files and one leak.

- A zip whose EOCD claims more entries than its bytes can hold (each central-directory entry needs at least 46 bytes) is refused with the usual mismatch error before the directory is walked. Before, a 214-byte `.docx` with a lying zip64 record spun the main request thread for minutes and exhausted the heap, taking the single-replica server down.
- HTML scripts, styles, comments and templates are now stripped in one linear pass instead of a lazy `[sS]*?` regex, so a file of unclosed `<script` openers no longer costs quadratic worker time.
- An image whose declared PNG dimensions exceed 30,000 px a side or 400 MP is refused before Photon decodes it, closing the decompression-bomb path where a tiny file decoded into gigabytes of RGBA.
- XLSX column padding before a far-out cell now counts against the same 200k-cell cap, so a sparse sheet cannot balloon into a multi-GB row array.
- An image that fails to prepare no longer leaves its stored original in `chat/` with no uploads row: the bytes are deleted before the request fails.
