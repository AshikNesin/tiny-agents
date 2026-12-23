import { reply, routes } from "../../../server/api/routes";
import { requireUser } from "@groot/core/utils/controller.utils";
import { dictationEndpoints as E } from "../contract";
import { Boom } from "@groot/core/errors";
import { issueDictationTicket } from "./dictation.ws";
import { featureOn } from "../../../server/api/options/features";

const router = routes();

router.on(E.ticket, "signedIn", (c) => {
  if (!featureOn("voice")) throw Boom.conflict("Turn on Voice input in Settings → Features.");
  return reply(c, {
    path: `/api/v1/dictation/ws?ticket=${issueDictationTicket(requireUser(c).userId)}`,
  });
});

export default router.hono;
