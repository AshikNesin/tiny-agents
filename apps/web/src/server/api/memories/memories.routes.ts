import { reply, routes } from "../routes";
import { parseBody, parseStringParam } from "@groot/core/utils/controller.utils";
import * as memoriesService from "./memories.service";
import { saveMemoryPageSchema } from "./memories.schema";
import { memoryEndpoints as E } from "../../../shared/api/memories";

const router = routes();

router.on(E.listPages, async (c) => reply(c, await memoriesService.listPages()));

router.on(E.savePage, "signedIn", async (c) => {
  const payload = await parseBody(c, saveMemoryPageSchema);
  return reply(c, await memoriesService.savePage(payload));
});

router.on(E.deletePage, "signedIn", async (c) =>
  reply(c, await memoriesService.deletePage(parseStringParam(c.req.param("id"), "id"))),
);

router.on(E.listRevisions, async (c) =>
  reply(c, await memoriesService.pageRevisions(parseStringParam(c.req.param("id"), "id"))),
);

router.on(E.undoPage, "signedIn", async (c) =>
  reply(c, await memoriesService.undoPage(parseStringParam(c.req.param("id"), "id"))),
);

router.on(E.dreamBot, "signedIn", async (c) =>
  reply(c, await memoriesService.dreamBot(parseStringParam(c.req.param("id"), "id"))),
);

router.on(E.exportAll, async (c) => reply(c, await memoriesService.exportAll()));

export default router.hono;
