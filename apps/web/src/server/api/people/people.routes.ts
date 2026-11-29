import { reply, routes } from "../routes";
import { parseBody, parseId } from "@groot/core/utils/controller.utils";
import { createUserSchema } from "@groot/core/auth/auth.schema";
import * as people from "./people.service";
import { peopleEndpoints as E } from "../../../shared/api/people";

const router = routes();

router.on(E.me, (c) => reply(c, { guest: c.get("viewer").kind === "guest" }));

router.on(E.list, async (c) => reply(c, { guests: await people.listGuests() }));

router.on(E.add, "signedIn", async (c) => {
  const body = await parseBody(c, createUserSchema);
  return reply(c, await people.addGuest(body), 201);
});

router.on(E.remove, "signedIn", async (c) =>
  reply(c, await people.removeGuest(parseId(c.req.param("userId"), "userId"))),
);

export default router.hono;
