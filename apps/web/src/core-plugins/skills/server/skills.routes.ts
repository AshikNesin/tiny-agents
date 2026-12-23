import { reply, routes } from "../../../server/api/routes";
import { parseBody, parseId, parseStringParam } from "@groot/core/utils/controller.utils";
import * as skillsService from "./skills.service";
import { createSkillSchema, previewSkillSchema, updateSkillSchema } from "./skills.schema";
import { skillEndpoints as E } from "../contract";

const router = routes();

router.on(E.list, async (c) => reply(c, await skillsService.list()));

router.on(E.preview, "signedIn", async (c) =>
  reply(c, await skillsService.preview(await parseBody(c, previewSkillSchema))),
);

router.on(E.create, "signedIn", async (c) => {
  const payload = await parseBody(c, createSkillSchema);
  return reply(c, await skillsService.create(payload), 201);
});

router.on(E.get, async (c) =>
  reply(c, await skillsService.get(parseStringParam(c.req.param("id"), "id"))),
);

router.on(E.update, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  return reply(c, await skillsService.update(id, await parseBody(c, updateSkillSchema)));
});

router.on(E.remove, "signedIn", async (c) => {
  await skillsService.remove(parseStringParam(c.req.param("id"), "id"));
  return reply(c, { deleted: true as const });
});

router.on(E.revisions, async (c) =>
  reply(c, await skillsService.revisions(parseStringParam(c.req.param("id"), "id"))),
);

router.on(E.restore, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const revision = parseId(c.req.param("revision"), "revision");
  return reply(c, await skillsService.restore(id, revision));
});

export default router.hono;
