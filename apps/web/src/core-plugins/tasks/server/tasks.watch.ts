import { createHash, randomBytes } from "node:crypto";
import { Boom } from "@groot/core/errors";
import { env } from "@groot/core/env";
import { logger } from "@groot/core/logger";
import { routeBodyLimit } from "@groot/core/middlewares/body-limit.middleware";
import { fillPath } from "../../../shared/api/endpoint";
import { watchHook, type TaskHookData, type TaskHookStateData } from "../contract";
import { NEXT_LOOK, checkinDue, isNothingNew, startOfLocalDay } from "../../../shared/checkin";
import { lookText, taskRequestId } from "../task-protocol";
import { submitToBot } from "../../../server/api/bots/bots.conversation";
import { reply, routes } from "../../../server/api/routes";
import { ownerTimeZone } from "../../../server/api/options/time-zone";
import { tasksHost, type TasksHost } from "./tasks.host";
import {
  findTaskByHook,
  listTasks,
  mayStartItself,
  recordSelfStart,
  recordTaskWork,
  requireDelegated,
  requireTask,
  setWatchHook,
  watchHookOf,
  type TaskRow,
} from "./tasks.service";
import { viewTasks } from "./tasks.view";

const HOOK_BODY_LIMIT_BYTES = 64 * 1024;
const HOOK_GAP_MS = 60_000;

async function lookAgain(host: TasksHost, id: string, now: Date, payload?: string): Promise<void> {
  const row = await requireDelegated(id);
  await recordTaskWork(id, { followedUpAt: now });
  await submitToBot(
    row.botId,
    {
      requestId: taskRequestId.look(id, now),
      text: lookText(payload),
    },
    host.runtime,
    { ownConversationId: row.conversationId },
  );
}

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

async function requireWatch(id: string): Promise<TaskRow> {
  const row = await requireTask(id);
  if (row.origin !== "watch") throw Boom.conflict("Only a watch can have a webhook URL");
  return row;
}

export async function makeWatchHook(id: string, now: Date): Promise<TaskHookData> {
  await requireWatch(id);
  const token = randomBytes(24).toString("base64url");
  await setWatchHook(id, sha256(token), now);
  return {
    url: `${env.ORIGIN.replace(/\/+$/, "")}/api/v1${fillPath(watchHook.path, { token })}`,
    madeAt: now,
  };
}

export async function watchHookState(id: string): Promise<TaskHookStateData> {
  await requireWatch(id);
  return watchHookOf(id);
}

async function fireWatchHook(
  host: TasksHost,
  token: string,
  payload: string,
  now: Date,
): Promise<boolean> {
  const row = await findTaskByHook(sha256(token));
  if (!row) throw Boom.notFound("No watch has this webhook URL");
  if (row.status === "done") throw Boom.conflict("This watch has stopped");
  if (row.followedUpAt && now.getTime() - row.followedUpAt.getTime() < HOOK_GAP_MS) return false;
  if (
    row.conversationId !== null &&
    host.runtime.busyConversations().includes(Number(row.conversationId))
  ) {
    return false;
  }
  await lookAgain(host, row.id, now, payload);
  return true;
}

export async function settleWatch(
  watch: TaskRow & { botId: string },
  reply: string,
  seen: boolean,
): Promise<void> {
  const first = watch.result === null;
  if (isNothingNew(reply)) {
    await recordTaskWork(watch.id, {
      ...(first ? { result: "Nothing to report yet.", seenAt: new Date() } : {}),
      trouble: null,
      stoppedAt: null,
      waitingFor: NEXT_LOOK,
    });
  } else {
    await recordTaskWork(watch.id, {
      result: reply,
      trouble: null,
      stoppedAt: null,
      waitingFor: NEXT_LOOK,
      seenAt: seen ? new Date() : null,
    });
  }
}

export async function tickWatches(
  host: TasksHost,
  now: Date = new Date(),
  timeZone: string = ownerTimeZone(),
): Promise<number> {
  const rows = (await listTasks()).filter(
    (row) => row.origin === "watch" && row.botId !== null && row.conversationId !== null,
  );
  const views = await viewTasks(rows, host.runtime);
  const dayStart = startOfLocalDay(now, timeZone);
  let looked = 0;
  for (const [index, row] of rows.entries()) {
    const view = views[index];
    if (view?.phase !== "waiting" || view.ask !== null || row.botId === null) continue;
    if (!checkinDue(now, row.followedUpAt ?? row.createdAt, timeZone)) continue;
    if (!(await mayStartItself(dayStart))) break;
    try {
      await lookAgain(host, row.id, now);
      await recordSelfStart(row.botId, "look", now);
      looked += 1;
    } catch (error) {
      logger.warn({ error, taskId: row.id }, "A watch could not look again");
    }
  }
  return looked;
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
