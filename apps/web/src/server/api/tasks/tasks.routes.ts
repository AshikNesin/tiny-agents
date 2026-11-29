import { reply, routes } from "../routes";
import { parseBody, parseStringParam } from "@groot/core/utils/controller.utils";
import * as taskService from "./tasks.service";
import { createTaskSchema, updateTaskSchema } from "./tasks.schema";
import { taskEndpoints as E } from "../../../shared/api/tasks";

const router = routes();

router.on(E.list, async (c) => reply(c, await taskService.list()));

router.on(E.create, "signedIn", async (c) => {
  const payload = await parseBody(c, createTaskSchema);
  return reply(c, await taskService.create(payload));
});

router.on(E.update, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const payload = await parseBody(c, updateTaskSchema);
  return reply(c, await taskService.update(id, payload));
});

router.on(E.remove, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  await taskService.remove(id);
  return reply(c, { deleted: true as const });
});

export default router.hono;
