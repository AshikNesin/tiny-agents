import { reply, routes } from "../routes";
import { requireUser } from "@groot/core/utils/controller.utils";
import { dictationEndpoints as E } from "../../../shared/api/dictation";
import { issueDictationTicket } from "./dictation.ws";

const router = routes();

router.on(E.ticket, "signedIn", (c) =>
  reply(c, {
    path: `/api/v1/dictation/ws?ticket=${issueDictationTicket(requireUser(c).userId)}`,
  }),
);

export default router.hono;
