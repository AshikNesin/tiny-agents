import type { TaskRecord, TaskStore } from "@tiny-agents/agent";
import { ownerOrNone } from "../../../server/api/bots/bots.owner";
import { createTask, listTasks, removeTask, updateTask, type TaskRow } from "./tasks.service";

function toRecord(row: TaskRow): TaskRecord {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    priority: row.priority,
    dueAt: row.dueAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null,
  };
}

export function createTaskStore(): TaskStore {
  return {
    async create(conversationId, input) {
      const addedBy = (await ownerOrNone(conversationId))?.bot.id;
      return toRecord(
        await createTask({
          title: input.title,
          description: input.description,
          priority: input.priority,
          dueAt: input.dueAt ? new Date(input.dueAt) : null,
          sourceKey: input.idempotencyKey,
          ...(addedBy ? { botId: addedBy, origin: "bot" as const } : {}),
        }),
      );
    },

    async list(_conversationId, filter) {
      return (await listTasks(filter?.status ? { status: filter.status } : {})).map(toRecord);
    },

    async update(_conversationId, id, input) {
      const row = await updateTask(id, {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.dueAt !== undefined ? { dueAt: input.dueAt ? new Date(input.dueAt) : null } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      });
      return row ? toRecord(row) : undefined;
    },

    async remove(_conversationId, id) {
      return removeTask(id);
    },
  };
}

export const taskStore = createTaskStore();
