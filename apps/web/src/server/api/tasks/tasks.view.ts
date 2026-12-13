import { inArray } from "drizzle-orm";
import type { AgentRuntime } from "@tiny-agents/agent";
import { bots, db } from "../../db";
import type { TaskBotRef, TaskData } from "../../../shared/api/tasks";
import { taskState } from "../../../shared/task-state";
import type { TaskRow } from "./tasks.service";

export type TaskViewRuntime = Pick<
  AgentRuntime,
  "busyConversations" | "pendingApprovals" | "pendingQuestions"
>;

async function botRefs(ids: string[]): Promise<Map<string, TaskBotRef>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: bots.id, name: bots.name })
    .from(bots)
    .where(inArray(bots.id, ids));
  return new Map(rows.map((row) => [row.id, row]));
}

export async function viewTasks(rows: TaskRow[], rt: TaskViewRuntime): Promise<TaskData[]> {
  const refs = await botRefs([...new Set(rows.flatMap((row) => (row.botId ? [row.botId] : [])))]);
  const busy = new Set(rt.busyConversations().map(String));
  return rows.map((row) => {
    const ref = row.conversationId === null ? undefined : Number(row.conversationId);
    const waits =
      ref === undefined
        ? { approvals: 0, questions: 0 }
        : { approvals: rt.pendingApprovals(ref), questions: rt.pendingQuestions(ref) };
    const { botId, ...rest } = row;
    return {
      ...rest,
      bot: botId ? (refs.get(botId) ?? null) : null,
      waits,
      state: taskState({
        status: row.status,
        delegated: botId !== null || row.conversationId !== null,
        started: row.conversationId !== null,
        busy: row.conversationId !== null && busy.has(row.conversationId),
        waits: waits.approvals + waits.questions,
        trouble: row.trouble,
        waitingFor: row.waitingFor,
        result: row.result,
      }),
    };
  });
}

export async function viewTask(row: TaskRow, rt: TaskViewRuntime): Promise<TaskData> {
  const [task] = await viewTasks([row], rt);
  if (!task) throw new Error("A task row produced no view");
  return task;
}
