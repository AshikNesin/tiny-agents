import { Boom } from "@groot/core/errors";
import { parseBody, parseQuery, parseStringParam } from "@groot/core/utils/controller.utils";
import { reply, routes } from "../../../server/api/routes";
import { answerQuestionsSchema, chatHistorySchema } from "../../../server/api/bots/bots.schema";
import { openSse } from "../../../server/api/streams/streams.sse";
import { getAgentRuntime } from "../../../server/api/bots/bots.runtime";
import * as taskService from "./tasks.service";
import {
  createTaskSchema,
  handOverSchema,
  dismissSchema,
  moveSchema,
  replySchema,
  snoozeSchema,
  taskApprovalSchema,
  updateTaskSchema,
} from "./tasks.schema";
import { tasksHost } from "./tasks.host";
import { viewHome, viewTask } from "./tasks.view";
import { makeWatchHook, watchHookState } from "./tasks.watch";
import {
  answerTaskQuestions,
  decideTaskApproval,
  taskApprovalIntent,
  dismissSuggestion,
  followTaskThread,
  handOver,
  moveTask,
  readTaskPage,
  readTaskThread,
  reportOnDone,
  replyToTask,
  stopTask,
  startSuggested,
  withdrawTaskMessage,
} from "./tasks.work";
import { taskEndpoints as E, taskStreams as S } from "../contract";
import type { BotStreamEvent } from "../../../shared/bot-stream";

const router = routes();

function parseWaitId(value: string | undefined): number {
  const taskId = Number(parseStringParam(value, "taskId"));
  if (!Number.isInteger(taskId) || taskId <= 0) throw Boom.badRequest("Invalid taskId");
  return taskId;
}

router.on(E.list, async (c) =>
  reply(c, await viewHome(await taskService.listTasks(), getAgentRuntime())),
);

router.on(E.snooze, "signedIn", async (c) => {
  const { key, until } = await parseBody(c, snoozeSchema);
  const kept = until !== null && until.getTime() > Date.now() ? until : null;
  await taskService.snoozeAsk(key, kept);
  return reply(c, { snoozedUntil: kept?.toISOString() ?? null });
});

router.on(E.seen, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const row = await taskService.markTaskSeen(id, new Date());
  if (!row) throw Boom.notFound("Task not found");
  return reply(c, await viewTask(row, getAgentRuntime()));
});

router.on(E.handOver, "signedIn", async (c) => {
  const payload = await parseBody(c, handOverSchema);
  return reply(c, await handOver(tasksHost(), payload), 201);
});

router.on(E.create, "signedIn", async (c) => {
  const payload = await parseBody(c, createTaskSchema);
  return reply(c, await viewTask(await taskService.createTask(payload), getAgentRuntime()));
});

router.on(E.update, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const payload = await parseBody(c, updateTaskSchema);
  const row = await taskService.updateTask(id, payload);
  if (!row) throw Boom.notFound("Task not found");
  if (payload.status === "done" && row.conversationId !== null) {
    await reportOnDone(tasksHost(), row);
  }
  return reply(c, await viewTask(row, getAgentRuntime()));
});

router.on(E.remove, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  if (!(await taskService.removeTask(id))) throw Boom.notFound("Task not found");
  return reply(c, { deleted: true as const });
});

router.on(E.thread, async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  return reply(c, await readTaskThread(tasksHost(), id));
});

router.on(E.threadPage, async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  return reply(c, await readTaskPage(tasksHost(), id, parseQuery(c, chatHistorySchema)));
});

router.on(S.thread, async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  await taskService.requireTask(id);
  return openSse<BotStreamEvent>(c, async (sse) =>
    sse.onClose(await followTaskThread(tasksHost(), id, sse)),
  );
});

router.on(E.reply, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const body = await parseBody(c, replySchema);
  return reply(c, await replyToTask(tasksHost(), id, body));
});

router.on(E.withdraw, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const requestId = parseStringParam(c.req.param("requestId"), "requestId");
  return reply(c, await withdrawTaskMessage(tasksHost(), id, requestId));
});

router.on(E.stop, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  await stopTask(tasksHost(), id);
  return reply(c, { stopped: true as const });
});

router.on(E.start, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  return reply(c, await startSuggested(tasksHost(), id));
});

router.on(E.hookState, async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  return reply(c, await watchHookState(id));
});

router.on(E.hook, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  return reply(c, await makeWatchHook(id, new Date()));
});

router.on(E.move, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const { botId } = await parseBody(c, moveSchema);
  return reply(c, await moveTask(tasksHost(), id, botId));
});

router.on(E.dismiss, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const { reason } = await parseBody(c, dismissSchema);
  await dismissSuggestion(id, reason ?? null);
  return reply(c, { deleted: true as const });
});

router.on(E.decide, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const choice = await parseBody(c, taskApprovalSchema);
  await decideTaskApproval(
    tasksHost(),
    id,
    parseWaitId(c.req.param("taskId")),
    choice,
    c.get("viewer"),
  );
  return reply(c, { decided: choice.decision });
});

router.on(E.approvalIntent, async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  return reply(c, await taskApprovalIntent(tasksHost(), id, parseWaitId(c.req.param("taskId"))));
});

router.on(E.answer, "signedIn", async (c) => {
  const id = parseStringParam(c.req.param("id"), "id");
  const payload = await parseBody(c, answerQuestionsSchema);
  await answerTaskQuestions(
    tasksHost(),
    id,
    parseWaitId(c.req.param("taskId")),
    payload.answers ?? null,
  );
  return reply(c, payload.answers ? { answered: true as const } : { dismissed: true as const });
});

export default router.hono;
