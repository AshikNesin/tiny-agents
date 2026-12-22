import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Boom } from "@groot/core/errors";
import { definePlugin } from "@tiny-agents/plugin";
import { cliDownload } from "../../shared/api/cli";
import type { AppPlugin } from "../../server/plugins";
import { routes } from "../../server/api/routes";

const router = routes();

router.on(cliDownload, async (c) => {
  const file = fileURLToPath(new URL("./tiny-agents", import.meta.url));
  if (!existsSync(file)) {
    throw Boom.notFound("This server was not built. In the repository, run: pnpm tiny-agents");
  }
  return c.body(await readFile(file, "utf8"), 200, {
    "content-type": "text/javascript; charset=utf-8",
  });
});

export const cliPlugin: AppPlugin = definePlugin({ id: "cli", surface: { open: router.hono } });
