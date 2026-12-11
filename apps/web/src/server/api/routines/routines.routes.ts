import { reply, routes } from "../routes";
import { parseBody, parseQuery, parseStringParam } from "@groot/core/utils/controller.utils";
import * as routinesService from "./routines.service";
import { rotateHook } from "./routines.hooks";
import {
  createRoutineSchema,
  listRunsSchema,
  rotateHookSchema,
  updateRoutineSchema,
} from "./routines.schema";
import { formatIst, safeParseSchedule } from "./routines.schedule";
import { routineEndpoints as E } from "../../../shared/api/routines";

const router = routes();

router.on(E.list, async (c) => reply(c, await routinesService.list()));

router.on(E.create, "signedIn", async (c) => {
  const payload = await parseBody(c, createRoutineSchema);
  const routine = await routinesService.create(payload);
  return reply(c, { ...routine, nextFireTimes: fireTimesOf(routine.schedule) }, 201);
});

router.on(E.recentRuns, async (c) => {
  const { limit } = parseQuery(c, listRunsSchema);
  return reply(c, { runs: await routinesService.recentRuns(limit) });
});

router.on(E.get, async (c) =>
  reply(c, await routinesService.get(parseStringParam(c.req.param("id"), "id"))),
);

router.on(E.update, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const payload = await parseBody(c, updateRoutineSchema);
  const routine = await routinesService.update(id, payload);
  return reply(c, {
    ...routine,
    nextFireTimes: fireTimesOf(routine.schedule),
  });
});

router.on(E.remove, "signedIn", async (c) => {
  await routinesService.remove(parseStringParam(c.req.param("id"), "id"));
  return reply(c, { deleted: true });
});

router.on(E.pause, "signedIn", async (c) =>
  reply(c, await routinesService.pause(parseStringParam(c.req.param("id"), "id"))),
);

router.on(E.resume, "signedIn", async (c) =>
  reply(c, await routinesService.resume(parseStringParam(c.req.param("id"), "id"))),
);

router.on(E.runNow, "signedIn", async (c) =>
  reply(c, await routinesService.runNow(parseStringParam(c.req.param("id"), "id"))),
);

router.on(E.rotateHook, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const { signed } = await parseBody(c, rotateHookSchema);
  return reply(c, await rotateHook(id, signed));
});

router.on(E.listRuns, async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const { limit } = parseQuery(c, listRunsSchema);
  return reply(c, { runs: await routinesService.listRuns(id, limit) });
});

function fireTimesOf(schedule: unknown): string[] {
  const parsed = safeParseSchedule(schedule);
  if (!parsed) return [];
  return routinesService.previewFireTimes(parsed, new Date()).map((time) => formatIst(time));
}

export default router.hono;
