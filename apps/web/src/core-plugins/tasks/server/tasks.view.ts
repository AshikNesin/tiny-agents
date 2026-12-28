import { inArray } from "drizzle-orm";
import type { AgentRuntime, ChatMessage } from "@tiny-agents/agent";
import { gatedCall } from "@tiny-agents/agent/wire";
import { bots, db } from "../../../server/db";
import {
  askKey,
  type OutsideAskData,
  type TaskBotRef,
  type TaskData,
  type TaskHomeData,
} from "../contract";
import type { CodeHandoffData } from "../../t3code/contract";
import {
  handoffsOfConversations,
  listHandoffs,
  pastDeadline,
  t3codeStatus,
  viewHandoffs,
} from "../../t3code/server/public";
import {
  chatAsk,
  handoffAsk,
  isQueued,
  signInAsk,
  taskAsk,
  taskPhase,
  type Ask,
  type HandoffFacts,
  type WaitFacts,
} from "../../../shared/task-state";
import { endOfLocalDay } from "../../../shared/checkin";
import { ownerTimeZone } from "../../../server/api/options/time-zone";
import { activeSnoozes, type TaskRow } from "./tasks.service";

export type TaskViewRuntime = Pick<
  AgentRuntime,
  "busyConversations" | "pendingApprovals" | "pendingQuestions" | "readChat"
> &
  Partial<Pick<AgentRuntime, "listCapabilities">>;

const NO_WAITS: WaitFacts = { approvals: 0, questions: 0, since: null, first: null };

function capabilityLabels(rt: TaskViewRuntime): Map<string, string> {
  try {
    const tools = (rt.listCapabilities?.() ?? []).flatMap((capability) => capability.tools);
    return new Map(tools.map((tool) => [tool.name, tool.askLabel ?? tool.label ?? tool.name]));
  } catch {
    return new Map();
  }
}

function toolLabels(rt: TaskViewRuntime): (name: string) => string {
  let labels: Map<string, string> | undefined;
  return (name) => {
    labels ??= capabilityLabels(rt);
    return labels.get(name) ?? name;
  };
}

function waitsIn(
  messages: readonly ChatMessage[],
  approvals: number,
  label: (name: string) => string,
): WaitFacts {
  let questions = 0;
  let since: Date | null = null;
  let first: string | null = null;
  for (const message of messages) {
    for (const call of message.toolCalls ?? []) {
      if (call.status !== "awaiting_approval" && call.status !== "awaiting_answer") continue;
      if (call.status === "awaiting_answer") questions += Math.max(call.questions?.length ?? 0, 1);
      if (since === null) {
        since = new Date(message.createdAt);
        first =
          call.status === "awaiting_approval"
            ? label(gatedCall(call).name)
            : (call.questions?.[0]?.question ?? null);
      }
    }
  }
  return { approvals, questions, since, first };
}

async function waitFacts(
  rt: TaskViewRuntime,
  conversation: number,
  label: (name: string) => string,
): Promise<WaitFacts> {
  const approvals = rt.pendingApprovals(conversation);
  if (approvals + rt.pendingQuestions(conversation) === 0) return NO_WAITS;
  const { messages } = await rt.readChat(conversation);
  return waitsIn(messages, approvals, label);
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

function handoffFacts(handoff: CodeHandoffData, now: Date): HandoffFacts {
  return {
    status: handoff.status,
    dismissed: handoff.dismissed,
    title: handoff.title,
    question: handoff.question,
    summary: handoff.summary,
    updatedAt: handoff.updatedAt,
    givenUp: handoff.status === "unsent" && pastDeadline(handoff.createdAt, now),
  };
}

export interface ViewClock {
  now: Date;
  timeZone: string;
}

const clockNow = (): ViewClock => ({ now: new Date(), timeZone: ownerTimeZone() });

export async function viewTasks(
  rows: TaskRow[],
  rt: TaskViewRuntime,
  clock: ViewClock = clockNow(),
): Promise<TaskData[]> {
  const { now } = clock;
  const dayEnds = endOfLocalDay(now, clock.timeZone);
  const refs = await botRefs([...new Set(rows.flatMap((row) => (row.botId ? [row.botId] : [])))]);
  const busy = new Set(rt.busyConversations().map(String));
  const runs = await handoffsByConversation(rows.flatMap((row) => row.conversationId ?? []));
  const snoozes = await activeSnoozes(now);
  const label = toolLabels(rt);
  const waits = new Map<string, WaitFacts>();
  for (const conversation of new Set(rows.flatMap((row) => row.conversationId ?? []))) {
    waits.set(conversation, await waitFacts(rt, Number(conversation), label));
  }
  return rows.map((row) => {
    const code = row.conversationId === null ? [] : (runs.get(row.conversationId) ?? []);
    const wait = (row.conversationId !== null && waits.get(row.conversationId)) || NO_WAITS;
    const facts = {
      ...row,
      busy: row.conversationId !== null && busy.has(row.conversationId),
      waits: wait,
      code: code.map((handoff) => handoffFacts(handoff, now)),
    };
    const ask = taskAsk(facts, dayEnds);
    const {
      botId,
      followedUpAt: _followedUpAt,
      seenAt: _seenAt,
      stoppedAt: _stoppedAt,
      ...rest
    } = row;
    return {
      ...rest,
      bot: botId ? (refs.get(botId) ?? null) : null,
      waits: { approvals: wait.approvals, questions: wait.questions },
      code,
      phase: taskPhase(facts),
      ask,
      unread: row.status !== "done" && row.result !== null && row.seenAt === null,
      snoozedUntil: ask ? (snoozes.get(askKey.task(row.id)) ?? null) : null,
    };
  });
}

export async function viewTask(row: TaskRow, rt: TaskViewRuntime): Promise<TaskData> {
  const [task] = await viewTasks([row], rt);
  if (!task) throw new Error("A task row produced no view");
  return task;
}

async function chatAsks(
  rt: TaskViewRuntime,
  label: (name: string) => string,
): Promise<{ bot: TaskBotRef; ask: Ask }[]> {
  const rows = await db
    .select({
      id: bots.id,
      name: bots.name,
      conversationId: bots.conversationId,
      lastActivityAt: bots.lastActivityAt,
    })
    .from(bots);
  const asks: { bot: TaskBotRef; ask: Ask }[] = [];
  for (const row of rows) {
    const ask = chatAsk(await waitFacts(rt, Number(row.conversationId), label), row.lastActivityAt);
    if (ask) asks.push({ bot: { id: row.id, name: row.name }, ask });
  }
  return asks;
}

async function outsideAsks(
  rt: TaskViewRuntime,
  clock: ViewClock = clockNow(),
): Promise<OutsideAskData[]> {
  const { now } = clock;
  const snoozes = await activeSnoozes(now);
  const snoozed = (key: string) => snoozes.get(key) ?? null;
  const asks: OutsideAskData[] = [];
  for (const { bot, ask } of await chatAsks(rt, toolLabels(rt))) {
    const key = askKey.chat(bot.id);
    asks.push({ key, kind: "chat", title: bot.name, bot, ask, snoozedUntil: snoozed(key) });
  }
  for (const handoff of await listHandoffs()) {
    if (handoff.inTask) continue;
    const ask = handoffAsk(handoffFacts(handoff, now));
    if (!ask) continue;
    const key = askKey.handoff(handoff.id);
    asks.push({
      key,
      kind: "handoff",
      title: handoff.title,
      bot: handoff.bot,
      handoff,
      ask,
      snoozedUntil: snoozed(key),
    });
  }
  const status = t3codeStatus(now.getTime());
  const signIn = signInAsk(status, status.tokenExpiresAt ?? status.checkedAt ?? now);
  if (signIn) {
    asks.push({
      key: askKey.signIn,
      kind: "t3code_sign_in",
      title: "Sign in to T3 Code again",
      bot: null,
      ask: signIn,
      snoozedUntil: snoozed(askKey.signIn),
    });
  }
  return asks;
}

export async function viewHome(
  rows: TaskRow[],
  rt: TaskViewRuntime,
  clock: ViewClock = clockNow(),
): Promise<TaskHomeData> {
  const tasks = await viewTasks(rows, rt, clock);
  const asks = await outsideAsks(rt, clock);
  return {
    tasks,
    asks,
    needsYou: tasks.filter(isQueued).length + asks.filter(isQueued).length,
  };
}
