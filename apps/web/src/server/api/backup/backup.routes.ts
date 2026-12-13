import { backupEndpoints as E } from "../../../shared/api/backup";
import { routes } from "../routes";
import { backupArchive } from "./backup.service";

const router = routes();

router.on(E.download, "stepUp", async () => {
  const day = new Date().toISOString().slice(0, 10);
  return new Response(await backupArchive(), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="tiny-agents-backup-${day}.zip"`,
      "cache-control": "no-store",
    },
  });
});

export default router.hono;
