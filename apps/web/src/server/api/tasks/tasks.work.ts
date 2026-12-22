import { createHash, randomBytes } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { Boom } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import { createId } from "@groot/core/utils/id.utils";
import {
  CHAT_WINDOW,
  STOPPED_BEFORE_REPLY,
  type AgentRuntime,
  type ChatEvent,
  type ChatPage,
  type ChatState,
  type OwnerAnswer,
  type ToolImage,
} from "@tiny-agents/agent";
import { gatedCall } from "@tiny-agents/agent/wire";
import type { Channel } from "@tiny-agents/plugin";
import { app } from "../../app-root";
import { bots, db } from "../../db";
import type {
  TaskData,
  TaskHandOverData,
  TaskHookStateData,
  TaskThread,
  TaskWait,
} from "../../../shared/api/tasks";
import { NEXT_LOOK, sameTitle } from "../../../shared/checkin";
import { trustOf } from "../../../shared/autonomy";
import { taskReportText } from "../../../shared/task-report";
import { openConversation, type ApprovalChoice, type BotChat } from "../bots/bots.chat";
import { conversationRef, startBotConversation, submitToBot } from "../bots/bots.conversation";
import { conversationBot, ownerBot, type ConversationOwner } from "../bots/bots.owner";
import { isBotWatched, watchBot } from "../bots/bots.viewers";
import type { ApprovalIntent } from "../../../shared/api/bots";
import type { RoutineHealth } from "../bots/bots.events";
import { withPickedTools } from "../bots/chats.service";
import { notifyTaskUpdate } from "../notifications/notifications.wiring";
import type { Viewer } from "../people/access";
import { ownerUserId } from "../people/people.service";
import type { SideCaller } from "../bots/side-call";
import { routeRequest, type RecentTask, type RouteCandidate } from "./tasks.router";
import {
  announceTasksChanged,
  closeRoutineTrouble,
  createTask,
  dismissTask,
  dismissedSuggestions,
  findTask,
  findTaskByConversation,
  findTaskByHook,
  listTasks,
  onTasksChanged,
  openRoutineTrouble,
  reassignTask,
  recordTaskWork,
  reopenTask,
  requireTask,
  setWatchHook,
  updateTask,
  watchHookOf,
  type TaskRow,
} from "./tasks.service";
import { viewTask } from "./tasks.view";
import {
  FOLLOW_UP_TEXT,
  isNothingNew,
  lookText,
  movedText,
  ownerReplyText,
  requestText,
  splitReply,
  startedByOwnerReply,
  startText,
  taskContextText,
  taskRequestId,
  taskThreadMessages,
} from "../../../shared/task-protocol";

type TaskWorkRuntime = Pick<
  AgentRuntime,
  | "createConversation"
  | "configure"
  | "submit"
  | "catalog"
  | "setYolo"
  | "listCapabilities"
  | "readChat"
  | "readChatPage"
  | "toolImage"
  | "watchChat"
  | "busyConversations"
  | "pendingApprovals"
  | "pendingQuestions"
  | "decideApproval"
  | "answerQuestions"
  | "dismissQuestions"
  | "abort"
  | "withdraw"
>;

export interface TasksHost {
  runtime: TaskWorkRuntime;
  sideCaller: SideCaller | undefined;
  channel: Pick<Channel, "post">;
}

export function setTasksHost(host: TasksHost | undefined): void {
  app().tasksHost = host;
}

export function tasksHost(): TasksHost {
  const host = app().tasksHost;
  if (!host) throw Boom.unavailable("Tasks are not ready yet. Try again in a moment.");
  return host;
}

const TITLE_CHARS = 120;
const DESCRIPTION_CHARS = 2_000;
const REPORT_CHARS = 600;
const THREAD_MESSAGES = 40;
const PREVIEW_CHARS = 200;

function taskTitle(text: string): string {
  const line = text.trim().split("\n")[0]?.trim() ?? "";
  return line.length > TITLE_CHARS ? `${line.slice(0, TITLE_CHARS - 1).trimEnd()}…` : line;
}

interface Candidate extends RouteCandidate {
  isDefault: boolean;
}

async function candidates(): Promise<Candidate[]> {
  return db
    .select({
      id: bots.id,
      name: bots.name,
      description: bots.description,
      isDefault: bots.isDefault,
    })
    .from(bots)
    .orderBy(desc(bots.lastActivityAt));
}

const RECENT_ROUTED = 8;

function handedByYou(rows: readonly TaskRow[], options: readonly Candidate[]): TaskRow[] {
  const known = new Set(options.map((option) => option.id));
  return rows
    .filter((row) => row.origin === "you" && row.botId !== null && known.has(row.botId))
    .toSorted((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

function recentTasks(handed: readonly TaskRow[], options: readonly Candidate[]): RecentTask[] {
  const names = new Map(options.map((option) => [option.id, option.name]));
  return handed
    .slice(0, RECENT_ROUTED)
    .map((row) => ({ title: row.title, bot: names.get(row.botId ?? "") ?? "" }));
}

const NO_BOTS_MESSAGE = "You have no bots yet. Create one, then hand work over.";

function defaultOrMostUsed(
  options: readonly Candidate[],
  handed: readonly TaskRow[],
): { botId: string; routed: "default" | "usual" } {
  const chosen = options.find((option) => option.isDefault);
  if (chosen) return { botId: chosen.id, routed: "default" };
  const counts = new Map<string, number>();
  for (const row of handed) counts.set(row.botId ?? "", (counts.get(row.botId ?? "") ?? 0) + 1);
  const most = options.reduce((best, option) =>
    (counts.get(option.id) ?? 0) > (counts.get(best.id) ?? 0) ? option : best,
  );
  return { botId: most.id, routed: "usual" };
}

async function start(
  host: TasksHost,
  row: TaskRow,
  botId: string,
  text: string,
  requestId: string = taskRequestId.start(row.id),
): Promise<void> {
  try {
    const conversationId = await startBotConversation(botId, host.runtime);
    const bot = await db.query.bots.findFirst({
      where: eq(bots.id, botId),
      columns: { autonomy: true },
    });
    const upTo = bot ? trustOf(bot.autonomy) : undefined;
    await host.runtime.setYolo(
      conversationRef(conversationId),
      upTo !== undefined,
      await ownerUserId(),
      upTo,
    );
    await recordTaskWork(row.id, { conversationId });
    await submitToBot(botId, { requestId, text }, host.runtime, {
      ownConversationId: conversationId,
    });
  } catch (error) {
    logger.warn({ error, taskId: row.id }, "A task could not start");
    await recordTaskWork(row.id, {
      conversationId: null,
      trouble: `It could not start: ${error instanceof Error ? error.message : String(error)}`,
    });
  }
}

export async function handOver(
  host: TasksHost,
  input: { text: string; botId?: string; watch?: boolean | undefined },
): Promise<TaskHandOverData> {
  const text = input.text.trim();
  let routed: TaskHandOverData["routed"] = "chosen";
  let alternative: TaskHandOverData["alternative"] = null;
  let botId = input.botId;
  if (botId) {
    const chosen = await db.query.bots.findFirst({
      where: eq(bots.id, botId),
      columns: { id: true },
    });
    if (!chosen) throw Boom.notFound("Bot not found");
  } else {
    const options = await candidates();
    if (options.length === 0) throw Boom.conflict(NO_BOTS_MESSAGE);
    const handed = handedByYou(await listTasks(), options);
    const route = await routeRequest(text, options, host.sideCaller, recentTasks(handed, options));
    if (route) {
      routed = "matched";
      botId = route.botId;
      const other = options.find((option) => option.id === route.alternativeId);
      if (other) alternative = { id: other.id, name: other.name };
    } else {
      ({ botId, routed } = defaultOrMostUsed(options, handed));
    }
  }
  const title = taskTitle(text);
  const row = await createTask({
    title,
    description: text === title ? "" : text.slice(0, DESCRIPTION_CHARS),
    status: "in_progress",
    botId,
    origin: input.watch ? "watch" : "you",
  });
  await start(host, row, botId, startText(text, input.watch === true));
  return { task: await viewTask(await requireTask(row.id), host.runtime), routed, alternative };
}

const SUGGESTION_KEY = "suggestion";

export async function suggestTask(
  host: TasksHost,
  input: { botId: string; title: string; description: string; sourceKey: string; start: boolean },
): Promise<TaskRow> {
  const row = await createTask({
    title: input.title,
    description: input.description,
    status: input.start ? "in_progress" : "todo",
    botId: input.botId,
    origin: SUGGESTION_KEY,
    sourceKey: input.sourceKey,
  });
  if (input.start && row.conversationId === null) {
    await start(host, row, input.botId, requestText(row));
  }
  return row;
}

export async function startSuggested(host: TasksHost, id: string): Promise<TaskData> {
  const row = await requireTask(id);
  if (row.botId === null || row.conversationId !== null) {
    throw Boom.conflict("This task is not a suggestion waiting to start");
  }
  await updateTask(id, { status: "in_progress" });
  await start(host, row, row.botId, requestText(row));
  return viewTask(await requireTask(id), host.runtime);
}

export async function dismissSuggestion(id: string, reason: string | null): Promise<void> {
  await requireTask(id);
  if (!(await dismissTask(id, reason))) {
    throw Boom.conflict("Only a suggestion that has not started can be dismissed");
  }
}

const HOOK_GAP_MS = 60_000;

export async function lookAgain(
  host: TasksHost,
  id: string,
  now: Date,
  payload?: string,
): Promise<void> {
  const row = await delegated(id);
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

export async function rotateWatchHook(
  id: string,
  now: Date,
): Promise<{ token: string; madeAt: Date }> {
  await requireWatch(id);
  const token = randomBytes(24).toString("base64url");
  await setWatchHook(id, sha256(token), now);
  return { token, madeAt: now };
}

export async function watchHookState(id: string): Promise<TaskHookStateData> {
  await requireWatch(id);
  return watchHookOf(id);
}

export async function fireWatchHook(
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

async function reportFinding(watch: TaskRow & { botId: string }, finding: string): Promise<void> {
  const title = taskTitle(finding);
  const known = [
    ...(await listTasks({ botId: watch.botId })).map((row) => row.title),
    ...(await dismissedSuggestions(watch.botId)).map((item) => item.title),
  ];
  if (known.some((other) => sameTitle(other, title))) return;
  const [first = "", ...more] = finding.trim().split("\n");
  const rest = first.trim() === title ? more.join("\n").trim() : finding.trim();
  await createTask({
    title,
    description: (rest || `Found by the watch "${watch.title}"`).slice(0, DESCRIPTION_CHARS),
    status: "todo",
    botId: watch.botId,
    origin: "bot",
  });
}

async function settleWatch(watch: TaskRow & { botId: string }, reply: string): Promise<void> {
  const first = watch.result === null;
  if (isNothingNew(reply)) {
    await recordTaskWork(watch.id, {
      ...(first ? { result: "Nothing to report yet." } : {}),
      trouble: null,
      waitingFor: NEXT_LOOK,
    });
  } else {
    await recordTaskWork(watch.id, { result: reply, trouble: null, waitingFor: NEXT_LOOK });
    if (!first) await reportFinding(watch, reply);
  }
}

export async function followUp(host: TasksHost, id: string, now: Date): Promise<void> {
  const row = await delegated(id);
  await recordTaskWork(id, { followedUpAt: now });
  await submitToBot(
    row.botId,
    { requestId: taskRequestId.followUp(id, now), text: FOLLOW_UP_TEXT },
    host.runtime,
    { ownConversationId: row.conversationId },
  );
}

export async function moveTask(host: TasksHost, id: string, botId: string): Promise<TaskData> {
  const row = await requireTask(id);
  if (row.botId === botId) throw Boom.conflict("That bot already has this task");
  const target = await db.query.bots.findFirst({
    where: eq(bots.id, botId),
    columns: { id: true },
  });
  if (!target) throw Boom.notFound("Bot not found");
  await reassignTask(id, botId);
  if (row.botId === null) {
    await reopenTask(id, { start: true });
    await start(host, row, botId, requestText(row));
    return viewTask(await requireTask(id), host.runtime);
  }
  if (row.conversationId !== null) {
    await reopenTask(id);
    await start(host, row, botId, movedText(requestText(row), row.result));
  }
  return viewTask(await requireTask(id), host.runtime);
}

async function delegated(id: string): Promise<TaskRow & { botId: string; conversationId: string }> {
  const row = await requireTask(id);
  if (row.botId === null || row.conversationId === null) {
    throw Boom.conflict("This task has no bot working on it");
  }
  return { ...row, botId: row.botId, conversationId: row.conversationId };
}

async function startWithReply(host: TasksHost, row: TaskRow, input: TaskReply): Promise<TaskData> {
  if (row.botId === null) throw Boom.conflict("This task has no bot working on it");
  await reopenTask(row.id, { start: true });
  await start(
    host,
    row,
    row.botId,
    ownerReplyText(requestText(row), row.trouble, input.text),
    input.requestId,
  );
  return viewTask(await requireTask(row.id), host.runtime);
}

export interface TaskReply {
  requestId?: string | undefined;
  text: string;
  attachments?: string[];
  tools?: string[];
  whenBusy?: "steer" | "followUp";
}

export async function replyToTask(
  host: TasksHost,
  id: string,
  input: TaskReply,
): Promise<TaskData> {
  const found = await requireTask(id);
  if (found.conversationId === null) {
    if (input.attachments?.length) {
      throw Boom.conflict("Files can be sent once the bot has started on this task");
    }
    return startWithReply(host, found, input);
  }
  const row = await delegated(id);
  await reopenTask(id);
  await submitToBot(
    row.botId,
    {
      requestId: input.requestId ?? taskRequestId.reply(id, createId()),
      text: await withPickedTools(row.botId, input.text.trim(), input.tools),
      ...(input.attachments?.length ? { attachments: input.attachments } : {}),
      whenBusy: input.whenBusy ?? "steer",
    },
    host.runtime,
    { ownConversationId: row.conversationId },
  );
  return viewTask(await requireTask(id), host.runtime);
}

async function taskConversation(host: TasksHost, id: string): Promise<BotChat> {
  const row = await delegated(id);
  return openConversation(row.botId, row.conversationId, host.runtime);
}

export async function stopTask(host: TasksHost, id: string): Promise<void> {
  await (await taskConversation(host, id)).abort();
  announceTasksChanged();
}

export async function withdrawTaskMessage(
  host: TasksHost,
  id: string,
  requestId: string,
): Promise<{ withdrawn: true }> {
  const result = await (await taskConversation(host, id)).withdraw(requestId);
  announceTasksChanged();
  return result;
}

function approvalPreview(args: Record<string, unknown>): string {
  const text = JSON.stringify(args);
  return text.length > PREVIEW_CHARS ? `${text.slice(0, PREVIEW_CHARS - 1)}…` : text;
}

function waitsIn(state: ChatState): TaskWait[] {
  const waits: TaskWait[] = [];
  for (const call of state.messages.flatMap((message) => message.toolCalls ?? [])) {
    if (call.taskId === undefined) continue;
    if (call.status === "awaiting_approval") {
      const gated = gatedCall(call);
      waits.push({
        kind: "approval",
        taskId: call.taskId,
        tool: gated.name,
        preview: approvalPreview(gated.args),
      });
    } else if (call.status === "awaiting_answer" && call.questions) {
      waits.push({ kind: "question", taskId: call.taskId, questions: call.questions });
    }
  }
  return waits;
}

export async function readTaskThread(host: TasksHost, id: string): Promise<TaskThread> {
  const row = await requireTask(id);
  if (row.conversationId === null) return { messages: [], waits: [], busy: false, queued: [] };
  const state = await host.runtime.readChat(conversationRef(row.conversationId));
  const messages = taskThreadMessages(state.messages, row.origin === "watch").slice(
    -THREAD_MESSAGES,
  );
  return { messages, waits: waitsIn(state), busy: state.busy, queued: [...state.queued] };
}

export async function taskToolImage(
  host: TasksHost,
  id: string,
  callId: string,
): Promise<ToolImage> {
  const { conversationId } = await requireTask(id);
  const image =
    conversationId === null
      ? undefined
      : await host.runtime.toolImage(conversationRef(conversationId), callId);
  if (!image) throw Boom.notFound("No image for this tool call");
  return image;
}

export async function readTaskPage(
  host: TasksHost,
  id: string,
  query: { before: string; limit: number },
): Promise<ChatPage | undefined> {
  const row = await requireTask(id);
  if (row.conversationId === null) return undefined;
  return host.runtime.readChatPage(conversationRef(row.conversationId), query);
}

const NOTHING_YET: ChatState = { messages: [], busy: false, queued: [] };

export async function followTaskThread(
  host: TasksHost,
  id: string,
  sink: { write(event: ChatEvent): void; end(): void },
): Promise<() => void> {
  const { conversationId } = await requireTask(id);
  const endSoThePageReconnects = () => sink.end();
  const offChanged = onTasksChanged(() => {
    void findTask(id)
      .then((now) => {
        if (now?.conversationId !== conversationId) sink.end();
      })
      .catch(endSoThePageReconnects);
  });
  if (conversationId === null) {
    sink.write({ type: "snapshot", state: NOTHING_YET });
    return offChanged;
  }
  const unwatch = watchBot(watchedTaskKey(id));
  try {
    const subscription = await host.runtime.watchChat(
      conversationRef(conversationId),
      (events) => {
        for (const event of events) sink.write(event);
      },
      { window: CHAT_WINDOW },
    );
    return () => {
      offChanged();
      unwatch();
      void subscription.stop();
    };
  } catch (error) {
    offChanged();
    unwatch();
    throw error;
  }
}

const watchedTaskKey = (id: string) => `task:${id}`;

function isTaskWatched(id: string): boolean {
  return isBotWatched(watchedTaskKey(id));
}

export async function decideTaskApproval(
  host: TasksHost,
  id: string,
  taskId: number,
  choice: ApprovalChoice,
  viewer: Viewer,
): Promise<void> {
  await (await taskConversation(host, id)).decide(taskId, choice, viewer);
  announceTasksChanged();
}

export async function taskApprovalIntent(
  host: TasksHost,
  id: string,
  taskId: number,
): Promise<ApprovalIntent> {
  return (await taskConversation(host, id)).intent(taskId);
}

export async function answerTaskQuestions(
  host: TasksHost,
  id: string,
  taskId: number,
  answers: OwnerAnswer[] | null,
): Promise<void> {
  await (await taskConversation(host, id)).answer(taskId, answers);
  announceTasksChanged();
}

const STOPPED_RESULT = "Stopped before it reported anything. Reply to carry on.";

async function recordStop(task: TaskRow): Promise<void> {
  if (task.result === null) await recordTaskWork(task.id, { result: STOPPED_RESULT });
  else announceTasksChanged();
}

async function recordTrouble(task: TaskRow, trouble: string, key: string): Promise<void> {
  await recordTaskWork(task.id, { trouble });
  await tellOwner(task, { kind: "trouble", text: trouble, key });
}

async function tellOwner(
  task: TaskRow,
  outcome: { kind: "ready" | "trouble"; text: string; key: string },
): Promise<void> {
  if (task.botId === null || isTaskWatched(task.id)) return;
  const bot = await db.query.bots.findFirst({
    where: eq(bots.id, task.botId),
    columns: { name: true },
  });
  if (!bot) return;
  notifyTaskUpdate(
    { id: task.id, title: task.title, botId: task.botId, botName: bot.name },
    outcome,
  );
}

export async function settleUnsettled(host: TasksHost): Promise<number> {
  const busy = new Set(host.runtime.busyConversations().map(String));
  const unsettled = (await listTasks()).filter(
    (row) =>
      row.conversationId !== null &&
      row.status !== "done" &&
      row.result === null &&
      row.trouble === null &&
      row.waitingFor === null &&
      !busy.has(row.conversationId),
  );
  for (const row of unsettled) {
    const conversationId = Number(row.conversationId);
    try {
      await settleTask(host, conversationId, () => host.runtime.readChat(conversationId));
    } catch (error) {
      logger.warn({ error, taskId: row.id }, "A task left unsettled could not be settled");
    }
  }
  return unsettled.length;
}

export async function settleTask(
  host: TasksHost,
  conversationId: number,
  chat: () => Promise<ChatState>,
): Promise<void> {
  const task = await findTaskByConversation(String(conversationId));
  if (!task) return;
  const state = await chat();
  const newest = state.messages.findLast((message) => message.role !== "marker");
  if (newest?.role === "user" && newest.status === "unanswered") {
    if (newest.error === STOPPED_BEFORE_REPLY) await recordStop(task);
    else await recordTrouble(task, newest.error || "The model failed.", newest.id);
    return;
  }
  const last = state.messages.findLast((message) => message.role === "assistant");
  if (!last || last.status === "streaming") return;
  if (last.status === "error") {
    await recordTrouble(task, last.error || "The model failed.", last.id);
    return;
  }
  if (last.status === "stopped") {
    await recordStop(task);
    return;
  }
  if (task.origin === "watch" && task.botId !== null) {
    const waits =
      host.runtime.pendingApprovals(conversationId) + host.runtime.pendingQuestions(conversationId);
    if (waits === 0 && last.text.trim()) {
      await settleWatch({ ...task, botId: task.botId }, last.text.trim());
    }
    return;
  }
  const { text, waitingFor, closeProposed } = splitReply(last.text);
  await recordTaskWork(task.id, { result: text || null, trouble: null, waitingFor, closeProposed });
  const waiting =
    host.runtime.pendingApprovals(conversationId) + host.runtime.pendingQuestions(conversationId);
  if (!text || waiting > 0 || task.botId === null) return;
  if (waitingFor === null) await tellOwner(task, { kind: "ready", text, key: last.id });
  const first = task.result === null || task.result === STOPPED_RESULT;
  const asked = state.messages
    .slice(0, state.messages.indexOf(last))
    .findLast((message) => message.role === "user");
  if (first || !startedByOwnerReply(asked?.requestId)) {
    await postReport(host, { ...task, botId: task.botId }, last.id, text);
  }
}

async function postReport(
  host: TasksHost,
  task: TaskRow & { botId: string },
  messageId: string,
  text: string,
): Promise<void> {
  const report =
    text.length > REPORT_CHARS ? `${text.slice(0, REPORT_CHARS - 1).trimEnd()}…` : text;
  try {
    await host.channel.post({
      botId: task.botId,
      requestId: taskRequestId.report(String(task.id), messageId),
      text: taskReportText(task.title, report),
      context: `You worked on the owner's task "${task.title}" in its own thread and reported:\n\n${report}`,
    });
  } catch (error) {
    logger.warn({ error, taskId: task.id }, "A task report could not be posted to the bot's chat");
  }
}

export async function reportOnDone(host: TasksHost, task: TaskRow): Promise<void> {
  if (task.botId === null || task.conversationId === null || task.origin === "watch") return;
  try {
    const { messages } = await host.runtime.readChat(conversationRef(task.conversationId));
    const last = messages.findLast((message) => message.role === "assistant");
    if (last?.status !== "done") return;
    const { text } = splitReply(last.text);
    if (text) await postReport(host, { ...task, botId: task.botId }, last.id, text);
  } catch (error) {
    logger.warn({ error, taskId: task.id }, "A finished task's last result could not be reported");
  }
}

export async function taskStarted(conversationId: number): Promise<void> {
  const task = await findTaskByConversation(String(conversationId));
  if (!task) return;
  if (task.trouble !== null) await recordTaskWork(task.id, { trouble: null });
  announceTasksChanged();
}

export async function taskWaitChanged(conversationId: number): Promise<void> {
  if (await findTaskByConversation(String(conversationId))) announceTasksChanged();
}

export async function taskConversationOwner(
  conversation: string,
): Promise<ConversationOwner | undefined> {
  const task = await findTaskByConversation(conversation);
  if (!task?.botId) return undefined;
  const bot = await db.query.bots.findFirst({ where: eq(bots.id, task.botId), ...ownerBot });
  return bot ? { kind: "task", bot: conversationBot(bot), taskId: task.id } : undefined;
}

export async function routineHealthChanged(health: RoutineHealth): Promise<void> {
  if (health.state === "trouble") {
    await openRoutineTrouble(health);
    return;
  }
  await closeRoutineTrouble(
    health.routineId,
    health.at,
    health.state === "fine" ? "The routine ran fine again." : "The schedule was deleted.",
  );
}

export async function taskContext(conversationId: number): Promise<string | undefined> {
  const task = await findTaskByConversation(String(conversationId));
  if (!task) return undefined;
  return taskContextText(task);
}
