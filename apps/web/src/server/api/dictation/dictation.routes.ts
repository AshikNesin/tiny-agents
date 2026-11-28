import { routes } from "../routes";
import { ok } from "@groot/core/utils/api-response.utils";
import { requireUser } from "@groot/core/utils/controller.utils";
import type { DictationTicket } from "../../../shared/api/dictation";
import { issueDictationTicket } from "./dictation.ws";

const router = routes();

router.post("/dictation/ticket", "signedIn", (c) =>
  ok<DictationTicket>(c, {
    path: `/api/v1/dictation/ws?ticket=${issueDictationTicket(requireUser(c).userId)}`,
  }),
);

export default router.hono;
