---
"tiny-agents": patch
---

A backup download no longer breaks when an upload is deleted or renamed while the zip is being made. `backupArchive` in `apps/web/src/server/api/backup/backup.service.ts` lists the uploads folder before it streams, and a file gone by the time its turn came failed the whole stream after the 200, leaving a cut-off zip. A file that is gone is now left out; each file is opened once and read from that open file. Files the storage is still writing (`*.tmp`) are left out too.
