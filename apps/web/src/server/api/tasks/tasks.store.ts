import { getAgentRuntime } from "../bots/bots.runtime";
import { ownerTurnOf, type ChatReader, type OwnerTurn } from "../bots/bots.owner";
import type { TaskRecord, TaskStore } from "@tiny-agents/agent";
import { createTask, listTasks, removeTask, updateTask, type TaskRow } from "./tasks.service";

const SHARED_MSG =
  "Tasks are the owner's: they can't be created or changed from a chat shared with guests. " +
  "Ask the owner to do it from one of their own chats. Nothing was changed.";

const UNATTENDED_MSG =
  "Tasks can only change in the owner's own turns, not in a routine run or another bot's " +
  "message. Nothing was changed.";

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

function refusalOf(turn: OwnerTurn): string {
  if (turn.status === "shared") return SHARED_MSG;
  return UNATTENDED_MSG;
}

function assertOwnerTurn(conversationId: number, runtime: () => ChatReader): Promise<void> {
  return ownerTurnOf(conversationId, runtime).then((turn) => {
    if (turn.status !== "owner") throw new Error(refusalOf(turn));
  });
}

export function createTaskStore(runtime: () => ChatReader = () => getAgentRuntime()): TaskStore {
  return {
    async create(conversationId, input) {
      await assertOwnerTurn(conversationId, runtime);
      return toRecord(
        await createTask({
          title: input.title,
          description: input.description,
          priority: input.priority,
          dueAt: input.dueAt ? new Date(input.dueAt) : null,
          sourceKey: input.idempotencyKey,
        }),
      );
    },

    async list(conversationId, filter) {
      await assertOwnerTurn(conversationId, runtime);
      return (await listTasks(filter?.status ? { status: filter.status } : {})).map(toRecord);
    },

    async update(conversationId, id, input) {
      await assertOwnerTurn(conversationId, runtime);
      const row = await updateTask(id, {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.dueAt !== undefined ? { dueAt: input.dueAt ? new Date(input.dueAt) : null } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      });
      return row ? toRecord(row) : undefined;
    },

    async remove(conversationId, id) {
      await assertOwnerTurn(conversationId, runtime);
      return removeTask(id);
    },
  };
}

export const taskStore = createTaskStore();
