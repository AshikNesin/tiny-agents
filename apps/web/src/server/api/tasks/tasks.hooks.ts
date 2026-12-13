import { Boom } from "@groot/core/errors";
import { env } from "@groot/core/env";
import { routeBodyLimit } from "@groot/core/middlewares/body-limit.middleware";
import { fillPath } from "../../../shared/api/endpoint";
import { watchHook } from "../../../shared/api/tasks";
import { reply, routes } from "../routes";
import { fireWatchHook, rotateWatchHook, tasksHost } from "./tasks.work";

const HOOK_BODY_LIMIT_BYTES = 64 * 1024;

export async function watchHookUrl(id: string): Promise<string> {
  const token = await rotateWatchHook(id);
  return `${env.ORIGIN.replace(/\/+$/, "")}/api/v1${fillPath(watchHook.path, { token })}`;
}

export const watchHookRouter = routes();

watchHookRouter.on(
  watchHook,
  "public",
  [
    routeBodyLimit(HOOK_BODY_LIMIT_BYTES, {
      onError: () => {
        throw Boom.entityTooLarge("Watch webhook payloads are limited to 64 KB");
      },
    }),
  ],
  async (c) => {
    const fired = await fireWatchHook(
      tasksHost(),
      c.req.param("token"),
      await c.req.text(),
      new Date(),
    );
    return reply(c, { fired }, 202);
  },
);
