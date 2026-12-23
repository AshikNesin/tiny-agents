import { and, desc, eq, inArray, notInArray } from "drizzle-orm";
import { Boom } from "@groot/core/errors";
import { logger } from "@groot/core/logger";
import type { McpCaller } from "@groot/core/mcp/mcp.routes";
import type { AgentRuntime, HarnessToolResult, WaitEvent } from "@tiny-agents/agent";
import { app } from "../../../server/app-root";
import { assistantCalls, assistants, bots, db } from "../../../server/db";
import type { McpToolOffer, McpToolResult } from "../../../server/plugins";
import type { Assistant, AssistantApproval } from "../contract";
import { outsideCallerConfig } from "../../../server/api/bots/bots.conversation";

const CALL_WAIT_MS = 50_000;
const CALLS_KEPT = 50;
const CALLS_SHOWN = 10;
const HOUR_MS = 3_600_000;

export type AssistantsRuntime = Pick<
  AgentRuntime,
  "catalog" | "toolSurface" | "createConversation" | "configure" | "pendingApprovals"
>;

type AssistantRow = typeof assistants.$inferSelect;

export interface AssistantsState {
  running: Map<string, Promise<HarnessToolResult>>;
  configured: Map<string, string>;
  waiting: Map<number, Map<number, AssistantApproval>>;
}

export function trackApproval(event: WaitEvent): void {
  if (event.kind !== "approval") return;
  const { waiting } = app().assistants;
  const tasks = waiting.get(event.conversation) ?? new Map<number, AssistantApproval>();
  if (event.change === "removed") {
    tasks.delete(event.task);
    if (tasks.size === 0) waiting.delete(event.conversation);
    return;
  }
  tasks.set(event.task, {
    taskId: event.task,
    tool: event.tool ?? "a tool",
    ...(event.preview !== undefined ? { preview: event.preview } : {}),
    ...(event.subject !== undefined ? { subject: event.subject } : {}),
    ...(event.expiresAt !== undefined ? { expiresAt: event.expiresAt } : {}),
  });
  waiting.set(event.conversation, tasks);
}

export function forgetAssistantState(): void {
  const state = app().assistants;
  state.running.clear();
  state.configured.clear();
  state.waiting.clear();
}

async function assistantOf(caller: McpCaller): Promise<AssistantRow> {
  const where = and(
    eq(assistants.userId, caller.user.userId),
    eq(assistants.clientId, caller.clientId),
  );
  const found = await db.query.assistants.findFirst({ where });
  if (found) return found;
  await db
    .insert(assistants)
    .values({ userId: caller.user.userId, clientId: caller.clientId })
    .onConflictDoNothing();
  return (await db.query.assistants.findFirst({ where }))!;
}

async function conversationOf(
  assistant: AssistantRow & { botId: string },
  rt: AssistantsRuntime,
): Promise<{ ref: number; surface: ReturnType<AgentRuntime["toolSurface"]> }> {
  const config = await outsideCallerConfig(assistant.botId, rt);
  const shape = JSON.stringify(config);
  const { configured } = app().assistants;
  let conversationId = assistant.conversationId;
  if (!conversationId) {
    conversationId = String(await rt.createConversation(config));
    await db.update(assistants).set({ conversationId }).where(eq(assistants.id, assistant.id));
  } else if (configured.get(conversationId) !== shape) {
    await rt.configure(Number(conversationId), config);
  }
  configured.set(conversationId, shape);
  return { ref: Number(conversationId), surface: rt.toolSurface(config.capabilities) };
}

function offered(surface: ReturnType<AgentRuntime["toolSurface"]>) {
  return surface.tools.filter((tool) => !tool.ownerOnly && !tool.chatOnly);
}

async function recordCall(
  assistantId: string,
  tool: string,
  failed: boolean,
  durationMs: number,
): Promise<void> {
  await db.insert(assistantCalls).values({ assistantId, tool, failed, durationMs });
  await db.update(assistants).set({ lastCallAt: new Date() }).where(eq(assistants.id, assistantId));
  const kept = await db
    .select({ id: assistantCalls.id })
    .from(assistantCalls)
    .where(eq(assistantCalls.assistantId, assistantId))
    .orderBy(desc(assistantCalls.createdAt), desc(assistantCalls.id))
    .limit(CALLS_KEPT);
  await db.delete(assistantCalls).where(
    and(
      eq(assistantCalls.assistantId, assistantId),
      notInArray(
        assistantCalls.id,
        kept.map((call) => call.id),
      ),
    ),
  );
}

function stillRunningText(name: string, needsApproval: boolean): string {
  return needsApproval
    ? `${name} has not run yet: it is waiting for the owner's approval in tiny-agents ` +
        `(Settings → Use from other apps). Ask them to approve it there, then call ${name} again with exactly ` +
        `the same arguments to get its result. Do not change the arguments, or it starts over.`
    : `${name} is still running. Call ${name} again with exactly the same arguments to get ` +
        `its result. Do not change the arguments, or it starts over.`;
}

function settledOrTimeout<T>(
  work: Promise<T>,
  ms: number,
  signal: AbortSignal,
): Promise<{ done: true; value: T } | { done: false }> {
  return new Promise((resolve, reject) => {
    const giveUp = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", giveUp);
      resolve({ done: false });
    };
    const timer = setTimeout(giveUp, ms);
    timer.unref?.();
    signal.addEventListener("abort", giveUp);
    work.then(
      (value) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", giveUp);
        resolve({ done: true, value });
      },
      (error: unknown) => {
        clearTimeout(timer);
        signal.removeEventListener("abort", giveUp);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}

async function callTool(
  caller: McpCaller,
  name: string,
  args: Record<string, unknown>,
  signal: AbortSignal,
  rt: AssistantsRuntime,
  waitMs: number,
): Promise<McpToolResult> {
  const assistant = await assistantOf(caller);
  if (!assistant.botId) {
    return { text: `${name} is not available: this connection has no bot.`, isError: true };
  }
  const { ref, surface } = await conversationOf({ ...assistant, botId: assistant.botId }, rt);
  if (!offered(surface).some((tool) => tool.name === name)) {
    return { text: `${name} is not available to this connection.`, isError: true };
  }
  const key = `${assistant.id}:${name}:${JSON.stringify(args)}`;
  const { running } = app().assistants;
  let result = running.get(key);
  if (!result) {
    const started = Date.now();
    const turn = String(Math.floor(started / HOUR_MS));
    result = surface.run({ ref, turn, name, args, system: "" }, () => {});
    running.set(key, result);
    void result
      .then((done) => recordCall(assistant.id, name, done.isError === true, Date.now() - started))
      .catch((error: unknown) =>
        logger.warn({ error, tool: name }, "Could not record an outside assistant's tool call"),
      );
  }
  const outcome = await settledOrTimeout(result, waitMs, signal).catch((error: unknown) => {
    running.delete(key);
    throw error;
  });
  if (!outcome.done) {
    const needsApproval = rt.pendingApprovals(ref) > 0;
    return {
      text: stillRunningText(name, needsApproval),
      isError: true,
      pending: needsApproval ? "approval" : "running",
    };
  }
  running.delete(key);
  return {
    text: outcome.value.content,
    ...(outcome.value.images ? { images: outcome.value.images } : {}),
    ...(outcome.value.isError ? { isError: true } : {}),
  };
}

export async function assistantTools(
  caller: McpCaller,
  rt: AssistantsRuntime,
  waitMs: number = CALL_WAIT_MS,
): Promise<McpToolOffer[]> {
  const assistant = await assistantOf(caller);
  if (!assistant.botId) return [];
  const config = await outsideCallerConfig(assistant.botId, rt);
  return offered(rt.toolSurface(config.capabilities)).map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    readOnly: tool.readOnly,
    call: (args, { signal }) => callTool(caller, tool.name, args, signal, rt, waitMs),
  }));
}

async function views(rows: AssistantRow[]): Promise<Assistant[]> {
  if (rows.length === 0) return [];
  const botIds = rows.flatMap((row) => (row.botId ? [row.botId] : []));
  const named = botIds.length
    ? await db.select({ id: bots.id, name: bots.name }).from(bots).where(inArray(bots.id, botIds))
    : [];
  return Promise.all(
    rows.map(async (row) => {
      const calls = await db
        .select()
        .from(assistantCalls)
        .where(eq(assistantCalls.assistantId, row.id))
        .orderBy(desc(assistantCalls.createdAt), desc(assistantCalls.id))
        .limit(CALLS_SHOWN);
      const pending = row.conversationId
        ? app().assistants.waiting.get(Number(row.conversationId))
        : undefined;
      return {
        id: row.id,
        clientId: row.clientId,
        bot: named.find((bot) => bot.id === row.botId) ?? null,
        lastCallAt: row.lastCallAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
        approvals: [...(pending?.values() ?? [])],
        calls: calls.map((call) => ({
          tool: call.tool,
          failed: call.failed,
          durationMs: call.durationMs,
          createdAt: call.createdAt.toISOString(),
        })),
      };
    }),
  );
}

export async function listAssistants(userId: number): Promise<Assistant[]> {
  return views(
    await db
      .select()
      .from(assistants)
      .where(eq(assistants.userId, userId))
      .orderBy(desc(assistants.createdAt)),
  );
}

async function ownAssistant(userId: number, id: string): Promise<AssistantRow> {
  const row = await db.query.assistants.findFirst({
    where: and(eq(assistants.id, id), eq(assistants.userId, userId)),
  });
  if (!row) throw Boom.notFound("Assistant connection not found");
  return row;
}

export async function bindAssistant(
  userId: number,
  id: string,
  botId: string | null,
): Promise<Assistant> {
  const row = await ownAssistant(userId, id);
  if (botId !== null) {
    const bot = await db.query.bots.findFirst({ where: eq(bots.id, botId), columns: { id: true } });
    if (!bot) throw Boom.notFound("Bot not found");
  }
  if (row.botId !== botId) {
    await db
      .update(assistants)
      .set({ botId, conversationId: null })
      .where(eq(assistants.id, row.id));
  }
  return (await views([await ownAssistant(userId, id)]))[0]!;
}

export async function decideAssistantApproval(
  userId: number,
  id: string,
  taskId: number,
  decision: "approved" | "denied",
  rt: Pick<AgentRuntime, "decideApproval">,
): Promise<Assistant> {
  const row = await ownAssistant(userId, id);
  const ref = row.conversationId ? Number(row.conversationId) : undefined;
  if (ref === undefined || !app().assistants.waiting.get(ref)?.has(taskId)) {
    throw Boom.notFound("That approval is no longer waiting");
  }
  await rt.decideApproval(ref, taskId, decision);
  return (await views([await ownAssistant(userId, id)]))[0]!;
}
