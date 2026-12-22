import { z } from "zod";
import { parseBody, parseStringParam, requireUser } from "@groot/core/utils/controller.utils";
import {
  ownChromeEndpoints as E,
  ownChromeExtension,
  ownChromeOpenEndpoints as Open,
} from "../../../shared/api/own-chrome";
import { reply, routes } from "../routes";
import { extensionZip } from "./extension-files";
import {
  chromeForKey,
  listOwnChromes,
  pairChrome,
  removeOwnChrome,
  startPairing,
} from "./own-chrome.service";
import { issueOwnChromeTicket } from "./own-chrome.socket";

const pairSchema = z.object({
  code: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(80),
});
const ticketSchema = z.object({ key: z.string().min(1).max(100) });

const router = routes();

router.on(E.list, async (c) => reply(c, await listOwnChromes()));

router.on(E.startPairing, "signedIn", (c) => reply(c, startPairing(requireUser(c).userId)));

router.on(ownChromeExtension, async (c) =>
  c.body(await extensionZip(), 200, {
    "content-type": "application/zip",
    "content-disposition": 'attachment; filename="tiny-agents-chrome.zip"',
  }),
);

router.on(E.remove, "signedIn", async (c) => {
  await removeOwnChrome(parseStringParam(c.req.param("id"), "id"));
  return reply(c, { deleted: true as const });
});

export const ownChromeRoutes = router.hono;

const open = routes();

open.on(Open.pair, "public", async (c) =>
  reply(c, { key: await pairChrome(await parseBody(c, pairSchema)) }),
);

open.on(Open.ticket, "public", async (c) => {
  const { key } = await parseBody(c, ticketSchema);
  const { id, userId } = await chromeForKey(key);
  return reply(c, { ticket: issueOwnChromeTicket({ userId, chromeId: id }) });
});

export const ownChromeOpenRoutes = open.hono;
