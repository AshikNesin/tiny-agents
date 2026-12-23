import { logger } from "@groot/core/logger";
import { createTasksToolkit } from "@tiny-agents/agent";
import { definePlugin } from "@tiny-agents/plugin";
import { onRoutineHealth } from "../../server/api/bots/bots.events";
import { NotificationEvents } from "../../server/api/notifications/notifications.slot";
import type { AppPlugin } from "../../server/plugins";
import { registerCheckinJobs, scheduleCheckins } from "./server/tasks.checkin";
import { setTasksHost } from "./server/tasks.host";
import { TASK_EVENTS } from "./server/tasks.notifications";
import tasksRoutes from "./server/tasks.routes";
import { taskStore } from "./server/tasks.store";
import { watchHookRouter } from "./server/tasks.watch";
import {
  routineHealthChanged,
  settleTask,
  settleUnsettled,
  taskContext,
  taskConversationOwner,
  taskStarted,
  taskWaitChanged,
} from "./server/tasks.work";

const quietly = (what: string, work: Promise<void>) =>
  work.catch((error: unknown) => logger.warn({ error }, `Tasks: ${what} failed`));

export const tasksPlugin: AppPlugin = definePlugin({
  id: "tasks",
  defaults: { bots: ["tasks"] },
  toolsets: () => [createTasksToolkit(taskStore)],
  context: ({ conversationId }) => taskContext(conversationId),
  give: [NotificationEvents.give(TASK_EVENTS)],
  surface: {
    routes: tasksRoutes,
    open: watchHookRouter.hono,
    jobs: registerCheckinJobs,
    ownsConversation: taskConversationOwner,
  },
  start(host) {
    setTasksHost(host);
    const offRoutineHealth = onRoutineHealth(routineHealthChanged);
    void quietly(
      "settling tasks left unsettled",
      settleUnsettled(host).then(() => undefined),
    );
    void scheduleCheckins().catch((error: unknown) =>
      logger.warn({ error }, "Scheduling the bot check-ins failed"),
    );
    return {
      on: {
        "turn.started": ({ conversationId }) =>
          quietly("a turn start", taskStarted(conversationId)),
        "turn.ended": ({ conversationId, chat }) =>
          quietly("settling a turn", settleTask(host, conversationId, chat)),
        "approval.waiting": ({ conversationId }) =>
          quietly("an approval wait", taskWaitChanged(conversationId)),
        "approval.answered": ({ conversationId }) =>
          quietly("an approval answer", taskWaitChanged(conversationId)),
        "question.waiting": ({ conversationId }) =>
          quietly("a question wait", taskWaitChanged(conversationId)),
        "question.answered": ({ conversationId }) =>
          quietly("a question answer", taskWaitChanged(conversationId)),
      },
      stop() {
        offRoutineHealth();
        setTasksHost(undefined);
      },
    };
  },
});
