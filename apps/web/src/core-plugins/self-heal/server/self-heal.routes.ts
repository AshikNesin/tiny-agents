import { z } from "zod";
import { Boom } from "@groot/core/errors";
import { rateLimit } from "@groot/core/middlewares/rate-limit.middleware";
import { parseBody } from "@groot/core/utils/controller.utils";
import { OWNER_VERDICTS, selfHealEndpoints as E } from "../contract";
import { app } from "../../../server/app-root";
import { reply, routes } from "../../../server/api/routes";
import { crashFix, crashSchema, reportCrash } from "./self-heal.report";
import { replyToFix, setVerdict, viewSelfHeal } from "./self-heal.service";
import { saveSelfHealSettings, settingsSchema } from "./self-heal.settings";

const router = routes();

router.on(E.get, async (c) => reply(c, await viewSelfHeal()));

router.on(E.save, "signedIn", async (c) => {
  saveSelfHealSettings(await parseBody(c, settingsSchema));
  return reply(c, await viewSelfHeal());
});

router.on(E.run, "signedIn", async (c) => {
  const loop = app().selfHeal;
  if (!loop) throw Boom.conflict("Self-heal has not started yet");
  await loop.tick(true);
  return reply(c, await viewSelfHeal());
});

const verdictSchema = z.object({ verdict: z.enum(OWNER_VERDICTS) });

router.on(E.verdict, "signedIn", async (c) => {
  const { verdict } = await parseBody(c, verdictSchema);
  await setVerdict(c.req.param("id"), verdict);
  return reply(c, await viewSelfHeal());
});

const replySchema = z.object({ text: z.string().trim().min(1).max(20_000) });

router.on(E.reply, "signedIn", async (c) => {
  const { text } = await parseBody(c, replySchema);
  await replyToFix(c.req.param("id"), text);
  return reply(c, await viewSelfHeal());
});

const reportLimit = rateLimit({
  name: "crash-reports",
  window: () => ({ windowMs: 10 * 60_000, max: 10 }),
  message: "Too many crash reports. Try again in a few minutes.",
});

router.on(E.report, "signedIn", [reportLimit], async (c) =>
  reply(c, await reportCrash(await parseBody(c, crashSchema))),
);

router.on(E.reported, async (c) => reply(c, await crashFix(c.req.param("id"))));

export default router.hono;
