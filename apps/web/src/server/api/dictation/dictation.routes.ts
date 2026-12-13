import { reply, routes } from "../routes";
import { requireUser } from "@groot/core/utils/controller.utils";
import { dictationEndpoints as E } from "../../../shared/api/dictation";
import { Boom } from "@groot/core/errors";
import { issueDictationTicket } from "./dictation.ws";
import { featureOn } from "../options/features";

const router = routes();

router.on(E.ticket, "signedIn", (c) => {
  if (!featureOn("voice")) throw Boom.conflict("Turn on Voice input in Settings → Features.");
  return reply(c, {
    path: `/api/v1/dictation/ws?ticket=${issueDictationTicket(requireUser(c).userId)}`,
  });
});

export default router.hono;
