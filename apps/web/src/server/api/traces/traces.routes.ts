import { reply, routes } from "../routes";
import { parseQuery, parseStringParam } from "@groot/core/utils/controller.utils";
import * as traces from "./traces.service";
import { listSessionsSchema, listSideCallsSchema } from "./traces.schema";
import { traceEndpoints as E } from "../../../shared/api/traces";

const router = routes();

router.on(E.summary, async (c) => reply(c, await traces.summary()));

router.on(E.sessions, async (c) => {
  const { kind, before } = parseQuery(c, listSessionsSchema);
  return reply(
    c,
    await traces.listSessions({
      ...(kind ? { kind } : {}),
      ...(before !== undefined ? { before } : {}),
    }),
  );
});

router.on(E.session, async (c) =>
  reply(c, await traces.getSession(parseStringParam(c.req.param("id"), "id"))),
);

router.on(E.sideCalls, async (c) => {
  const { before } = parseQuery(c, listSideCallsSchema);
  return reply(c, await traces.listSideCalls(before !== undefined ? { before } : {}));
});

export default router.hono;
