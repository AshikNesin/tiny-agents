import { reply, routes } from "../routes";
import { parseBody, parseQuery, parseStringParam } from "@groot/core/utils/controller.utils";
import * as memoriesService from "./memories.service";
import { createMemorySchema, listMemoriesSchema, updateMemorySchema } from "./memories.schema";
import { memoryEndpoints as E } from "../../../shared/api/memories";

const router = routes();

router.on(E.list, async (c) => {
  const { includeArchived } = parseQuery(c, listMemoriesSchema);
  return reply(c, {
    memories: await memoriesService.list(
      parseStringParam(c.req.param("id"), "id"),
      includeArchived,
    ),
  });
});

router.on(E.create, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const payload = await parseBody(c, createMemorySchema);
  return reply(c, { memory: await memoriesService.create(id, payload) }, 201);
});

router.on(E.update, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const payload = await parseBody(c, updateMemorySchema);
  return reply(c, { memory: await memoriesService.update(id, payload) });
});

router.on(E.remove, "signedIn", async (c) =>
  reply(c, await memoriesService.remove(parseStringParam(c.req.param("id"), "id"))),
);

export default router.hono;
