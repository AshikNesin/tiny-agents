import { inArray } from "drizzle-orm";
import type { AgentRuntime } from "@tiny-agents/agent";
import { bots, db } from "../../db";
import type { TaskBotRef, TaskData } from "../../../shared/api/tasks";
import type { CodeHandoffData } from "../../../shared/api/t3code";
import { viewHandoffs } from "../t3code/handoffs.service";
import { handoffsOfConversations } from "../t3code/handoffs.store";
import { taskState } from "../../../shared/task-state";
import type { TaskRow } from "./tasks.service";

export type TaskViewRuntime = Pick<
  AgentRuntime,
  "busyConversations" | "pendingApprovals" | "pendingQuestions" | "readChat"
>;

async function questionsWaiting(rt: TaskViewRuntime, ref: number): Promise<number> {
  if (rt.pendingQuestions(ref) === 0) return 0;
  const { messages } = await rt.readChat(ref);
  return messages
    .flatMap((message) => message.toolCalls ?? [])
    .filter((call) => call.status === "awaiting_answer")
    .reduce((sum, call) => sum + Math.max(call.questions?.length ?? 0, 1), 0);
}

async function botRefs(ids: string[]): Promise<Map<string, TaskBotRef>> {
  if (ids.length === 0) return new Map();
  const rows = await db
    .select({ id: bots.id, name: bots.name })
    .from(bots)
    .where(inArray(bots.id, ids));
  return new Map(rows.map((row) => [row.id, row]));
}

async function handoffsByConversation(
  conversations: string[],
): Promise<Map<string, CodeHandoffData[]>> {
  const byConversation = new Map<string, CodeHandoffData[]>();
  for (const handoff of await viewHandoffs(await handoffsOfConversations(conversations))) {
    if (handoff.conversationId === null) continue;
    const list = byConversation.get(handoff.conversationId) ?? [];
    list.push(handoff);
    byConversation.set(handoff.conversationId, list);
  }
  return byConversation;
}

export async function viewTasks(rows: TaskRow[], rt: TaskViewRuntime): Promise<TaskData[]> {
  const refs = await botRefs([...new Set(rows.flatMap((row) => (row.botId ? [row.botId] : [])))]);
  const busy = new Set(rt.busyConversations().map(String));
  const runs = await handoffsByConversation(rows.flatMap((row) => row.conversationId ?? []));
  const questions = new Map<string, number>();
  for (const conversation of new Set(rows.flatMap((row) => row.conversationId ?? []))) {
    questions.set(conversation, await questionsWaiting(rt, Number(conversation)));
  }
  return rows.map((row) => {
    const code = row.conversationId === null ? [] : (runs.get(row.conversationId) ?? []);
    const waits =
      row.conversationId === null
        ? { approvals: 0, questions: 0 }
        : {
            approvals: rt.pendingApprovals(Number(row.conversationId)),
            questions: questions.get(row.conversationId) ?? 0,
          };
    const { botId, followedUpAt: _followedUpAt, ...rest } = row;
    return {
      ...rest,
      bot: botId ? (refs.get(botId) ?? null) : null,
      waits,
      code,
      state: taskState(
        { ...row, assigned: botId !== null, waits, code },
        row.conversationId !== null && busy.has(row.conversationId),
      ),
    };
  });
}

export async function viewTask(row: TaskRow, rt: TaskViewRuntime): Promise<TaskData> {
  const [task] = await viewTasks([row], rt);
  if (!task) throw new Error("A task row produced no view");
  return task;
}
