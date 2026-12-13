import { and, asc, eq, inArray, isNotNull } from "drizzle-orm";
import type { AgentRuntime } from "@tiny-agents/agent";
import { bots, codeHandoffs, codeThreads, db } from "../../db";
import type { TaskBotRef, TaskCodeRun, TaskData } from "../../../shared/api/tasks";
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

async function codeRuns(conversations: string[]): Promise<Map<string, TaskCodeRun[]>> {
  const runs = new Map<string, TaskCodeRun[]>();
  if (conversations.length === 0) return runs;
  const rows = await db
    .select({
      conversationId: codeHandoffs.conversationId,
      threadId: codeHandoffs.threadId,
      title: codeHandoffs.title,
      task: codeHandoffs.task,
      status: codeHandoffs.status,
      attention: codeThreads.attention,
    })
    .from(codeHandoffs)
    .leftJoin(codeThreads, eq(codeThreads.id, codeHandoffs.threadId))
    .where(
      and(inArray(codeHandoffs.conversationId, conversations), isNotNull(codeHandoffs.threadId)),
    )
    .orderBy(asc(codeHandoffs.createdAt));
  for (const row of rows) {
    if (row.conversationId === null || row.threadId === null) continue;
    const list = runs.get(row.conversationId) ?? [];
    list.push({
      threadId: row.threadId,
      title: row.title ?? row.task,
      running: row.status !== "finished",
      attention: row.attention,
    });
    runs.set(row.conversationId, list);
  }
  return runs;
}

export async function viewTasks(rows: TaskRow[], rt: TaskViewRuntime): Promise<TaskData[]> {
  const refs = await botRefs([...new Set(rows.flatMap((row) => (row.botId ? [row.botId] : [])))]);
  const busy = new Set(rt.busyConversations().map(String));
  const runs = await codeRuns(rows.flatMap((row) => row.conversationId ?? []));
  return rows.map((row) => {
    const code = row.conversationId === null ? [] : (runs.get(row.conversationId) ?? []);
    const ref = row.conversationId === null ? undefined : Number(row.conversationId);
    const waits =
      ref === undefined
        ? { approvals: 0, questions: 0 }
        : { approvals: rt.pendingApprovals(ref), questions: rt.pendingQuestions(ref) };
    const { botId, followedUpAt: _followedUpAt, rank: _rank, ...rest } = row;
    return {
      ...rest,
      bot: botId ? (refs.get(botId) ?? null) : null,
      waits,
      code,
      state: taskState({
        status: row.status,
        delegated: botId !== null || row.conversationId !== null,
        started: row.conversationId !== null,
        busy:
          (row.conversationId !== null && busy.has(row.conversationId)) ||
          code.some((run) => run.running),
        waits:
          waits.approvals + waits.questions + code.filter((run) => run.attention !== null).length,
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
