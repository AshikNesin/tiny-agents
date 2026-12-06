import { Boom } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import { routeBodyLimit } from "@groot/core/middlewares/body-limit.middleware";
import { telegramWebhook } from "../../../shared/api/telegram";
import { app } from "../../app-root";
import { reply, routes } from "../routes";

const router = routes();

router.on(
  telegramWebhook,
  "public",
  [
    routeBodyLimit(1024 * 1024, {
      onError: () => {
        throw Boom.entityTooLarge("Telegram updates are limited to 1 MB");
      },
    }),
  ],
  async (c) => {
    const bridge = app().telegram;
    if (!bridge) throw Boom.notFound("No Telegram channel is set up.");
    if (!bridge.accepts(c.req.header("x-telegram-bot-api-secret-token"))) {
      throw Boom.unauthorized("Bad secret token");
    }
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      throw Boom.badRequest("A Telegram update is JSON");
    }
    try {
      return reply(c, { accepted: await bridge.receive(body) });
    } catch (error) {
      logger.warn({ error }, "Telegram: a message could not reach the bot");
      return reply(c, { accepted: false });
    }
  },
);

export default router.hono;
