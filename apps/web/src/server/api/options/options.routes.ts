import { z } from "zod";
import { Boom } from "@groot/core/errors";
import { notificationService } from "@groot/core/notification/notification.service";
import { parseBody } from "@groot/core/utils/controller.utils";
import { optionEndpoints as E, type OptionKey } from "../../../shared/api/options";
import { reply, routes } from "../routes";
import { reinstallOptionCapabilities } from "../bots/bots.runtime";
import { restartBrowserSessions } from "../bots/browser.sessions";
import { restartComputerSessions } from "../bots/computer.sessions";
import { isOptionKey, listOptions, saveOption } from "./options";

const router = routes();

const saveSchema = z.object({ value: z.string().max(10_000) });

async function applyOption(key: OptionKey): Promise<void> {
  if (key.startsWith("pushover")) {
    await notificationService.validate();
    return;
  }
  if (key.startsWith("browser")) await restartBrowserSessions();
  if (key.startsWith("computer")) await restartComputerSessions();
  await reinstallOptionCapabilities();
}

router.on(E.list, (c) => reply(c, { options: listOptions() }));

router.on(E.save, "signedIn", async (c) => {
  const key = c.req.param("key");
  if (!isOptionKey(key)) throw Boom.notFound(`No setting named ${key}`);
  const { value } = await parseBody(c, saveSchema);
  saveOption(key, value);
  await applyOption(key);
  return reply(c, { options: listOptions() });
});

export default router.hono;
