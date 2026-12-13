import { reply, routes } from "../routes";
import { Boom } from "@groot/core/errors";
import { updateEndpoints as E } from "../../../shared/api/system";
import { requestApply, requestCheck, updateView } from "./updates.service";

const router = routes();

const NOT_SUPERVISED = "Updates from the app need the server started with `pnpm local`";

router.on(E.get, (c) => reply(c, updateView()));

router.on(E.check, "signedIn", (c) => {
  if (!requestCheck()) throw Boom.conflict(NOT_SUPERVISED);
  return reply(c, updateView(), 202);
});

router.on(E.apply, "signedIn", (c) => {
  if (!requestApply()) throw Boom.conflict(NOT_SUPERVISED);
  return reply(c, updateView(), 202);
});

export default router.hono;
