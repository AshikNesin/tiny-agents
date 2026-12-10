---
"tiny-agents": patch
---

Code's Changes pane no longer keeps showing an old version of a file after a turn is run again. A file read while the turn was rewinding was cached under the newer version's hash, so when the rerun wrote the same bytes again the pane showed the stale read. The review file response now carries its content hash, and the pane files each read under that hash.
