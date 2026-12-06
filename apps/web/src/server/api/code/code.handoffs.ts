import { and, asc, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { bots, codeHandoffFinishes, codeHandoffs, db, type CodeHandoff } from "../../db";
import { handoffMachine } from "../../../shared/machines/handoff";
import { threadRef } from "./code.threads";

export type ThreadHandoff = CodeHandoff & { threadId: string };

const hasThread = (row: CodeHandoff | undefined): row is ThreadHandoff =>
  row !== undefined && row.threadId !== null;

export interface HandoffInput {
  botId: string;
  conversationId: string;
  idempotencyKey: string;
  task: string;
  cwd?: string;
  threadId: string;
  title?: string | null;
}

export async function findHandoffByKey(key: string): Promise<CodeHandoff | undefined> {
  return db.query.codeHandoffs.findFirst({ where: eq(codeHandoffs.idempotencyKey, key) });
}

export async function recordHandoff(input: HandoffInput): Promise<ThreadHandoff> {
  await db
    .insert(codeHandoffs)
    .values({
      botId: input.botId,
      conversationId: input.conversationId,
      idempotencyKey: input.idempotencyKey,
      task: input.task,
      cwd: input.cwd ?? null,
      threadId: input.threadId,
      title: input.title ?? null,
      status: "running",
    })
    .onConflictDoNothing();
  const row = await findHandoffByKey(input.idempotencyKey);
  if (!hasThread(row)) throw new Error("hand-off row missing after insert");
  return row;
}

export async function claimHandoff(input: HandoffClaim): Promise<boolean> {
  const claimed = await db
    .insert(codeHandoffs)
    .values({
      botId: input.botId,
      conversationId: input.conversationId,
      idempotencyKey: input.idempotencyKey,
      task: input.task,
      cwd: input.cwd ?? null,
      threadId: null,
      status: "starting",
    })
    .onConflictDoNothing()
    .returning({ id: codeHandoffs.id });
  return claimed.length > 0;
}

async function startedHandoff(key: string, threadId: string): Promise<ThreadHandoff> {
  await db
    .update(codeHandoffs)
    .set({ threadId, status: "running" })
    .where(and(eq(codeHandoffs.idempotencyKey, key), eq(codeHandoffs.status, "starting")));
  const row = await findHandoffByKey(key);
  if (!hasThread(row)) throw new Error("hand-off row missing after start");
  return row;
}

async function dropHandoffClaim(key: string): Promise<void> {
  await db
    .delete(codeHandoffs)
    .where(and(eq(codeHandoffs.idempotencyKey, key), eq(codeHandoffs.status, "starting")));
}

async function forgetHandoff(id: string): Promise<void> {
  await db
    .delete(codeHandoffs)
    .where(and(eq(codeHandoffs.id, id), eq(codeHandoffs.status, "running")));
}

export async function listHandoffs(
  botId: string,
  options: { limit?: number; instanceId?: string } = {},
): Promise<ThreadHandoff[]> {
  const rows = (
    await db
      .select()
      .from(codeHandoffs)
      .where(and(eq(codeHandoffs.botId, botId), isNotNull(codeHandoffs.threadId)))
      .orderBy(desc(codeHandoffs.createdAt))
      .limit(options.instanceId ? 200 : (options.limit ?? 20))
  ).filter(hasThread);
  const filtered = options.instanceId
    ? rows.filter((r) => threadRef(r.threadId)?.instanceId === options.instanceId)
    : rows;
  return filtered.slice(0, options.limit ?? 20);
}

export async function findHandoff(
  botId: string,
  threadId: string,
): Promise<ThreadHandoff | undefined> {
  const row = await db.query.codeHandoffs.findFirst({
    where: and(eq(codeHandoffs.botId, botId), eq(codeHandoffs.threadId, threadId)),
    orderBy: desc(codeHandoffs.createdAt),
  });
  return hasThread(row) ? row : undefined;
}

async function reopenHandoff(id: string): Promise<void> {
  await db
    .update(codeHandoffs)
    .set({ status: "running", finishedAt: new Date() })
    .where(
      and(
        eq(codeHandoffs.id, id),
        inArray(codeHandoffs.status, handoffMachine.sourcesOf("running")),
      ),
    );
}

async function askedFrom(id: string, conversationId: string): Promise<string | null> {
  const row = await db.query.codeHandoffs.findFirst({
    where: eq(codeHandoffs.id, id),
    columns: { conversationId: true },
  });
  await db.update(codeHandoffs).set({ conversationId }).where(eq(codeHandoffs.id, id));
  return row?.conversationId ?? null;
}

export function endsHandoff(handoff: CodeHandoff, endedAt: number): boolean {
  return handoff.finishedAt
    ? endedAt > handoff.finishedAt.getTime()
    : endedAt >= handoff.createdAt.getTime();
}

export async function runningHandoffs(threadIds?: string[]): Promise<ThreadHandoff[]> {
  const running = eq(codeHandoffs.status, "running");
  const rows = await db
    .select()
    .from(codeHandoffs)
    .where(threadIds ? and(running, inArray(codeHandoffs.threadId, threadIds)) : running);
  return rows.filter(hasThread);
}

export async function finishHandoffOnce(id: string): Promise<boolean> {
  const updated = await db
    .update(codeHandoffs)
    .set({ status: "finished", finishedAt: new Date() })
    .where(
      and(
        eq(codeHandoffs.id, id),
        inArray(codeHandoffs.status, handoffMachine.sourcesOf("finished")),
      ),
    )
    .returning({ id: codeHandoffs.id });
  return updated.length > 0;
}

export interface OwedFinish {
  id: string;
  botId: string;
  conversationId: string | null;
  threadId: string | null;
  requestId: string;
  harness: string;
  text: string;
}

export function oweFinish(
  handoff: ThreadHandoff,
  finish: { requestId: string; harness: string; text: string },
): OwedFinish | undefined {
  return db.transaction((tx) => {
    const recorded = tx
      .select({ id: codeHandoffFinishes.id })
      .from(codeHandoffFinishes)
      .where(eq(codeHandoffFinishes.requestId, finish.requestId))
      .get();
    if (recorded) return undefined;
    const won = tx
      .update(codeHandoffs)
      .set({ status: "finished", finishedAt: new Date() })
      .where(
        and(
          eq(codeHandoffs.id, handoff.id),
          inArray(codeHandoffs.status, handoffMachine.sourcesOf("finished")),
        ),
      )
      .returning({ id: codeHandoffs.id })
      .all();
    if (won.length === 0) return undefined;
    const row = tx
      .insert(codeHandoffFinishes)
      .values({ handoffId: handoff.id, ...finish })
      .returning({ id: codeHandoffFinishes.id })
      .get();
    return {
      id: row.id,
      botId: handoff.botId,
      conversationId: handoff.conversationId,
      threadId: handoff.threadId,
      ...finish,
    };
  });
}

export async function owedFinishes(): Promise<OwedFinish[]> {
  return db
    .select({
      id: codeHandoffFinishes.id,
      botId: codeHandoffs.botId,
      conversationId: codeHandoffs.conversationId,
      threadId: codeHandoffs.threadId,
      requestId: codeHandoffFinishes.requestId,
      harness: codeHandoffFinishes.harness,
      text: codeHandoffFinishes.text,
    })
    .from(codeHandoffFinishes)
    .innerJoin(codeHandoffs, eq(codeHandoffs.id, codeHandoffFinishes.handoffId))
    .where(isNull(codeHandoffFinishes.deliveredAt))
    .orderBy(asc(codeHandoffFinishes.createdAt));
}

export async function markFinishDelivered(id: string): Promise<void> {
  await db
    .update(codeHandoffFinishes)
    .set({ deliveredAt: new Date() })
    .where(eq(codeHandoffFinishes.id, id));
}

export async function projectHandoffOf(threadId: string): Promise<ThreadHandoff | undefined> {
  const [row] = await db
    .select({ handoff: codeHandoffs })
    .from(codeHandoffs)
    .innerJoin(bots, eq(bots.id, codeHandoffs.botId))
    .where(and(eq(codeHandoffs.threadId, threadId), isNotNull(bots.projectId)))
    .orderBy(desc(codeHandoffs.createdAt))
    .limit(1);
  return hasThread(row?.handoff) ? row.handoff : undefined;
}

export async function oweReport(
  handoff: ThreadHandoff,
  report: { requestId: string; harness: string; text: string },
): Promise<boolean> {
  const rows = await db
    .insert(codeHandoffFinishes)
    .values({ handoffId: handoff.id, ...report })
    .onConflictDoNothing()
    .returning({ id: codeHandoffFinishes.id });
  return rows.length > 0;
}

export interface HandoffClaim {
  botId: string;
  conversationId: string;
  idempotencyKey: string;
  task: string;
  cwd?: string;
}

export async function startHandoff(
  claim: HandoffClaim,
  start: () => Promise<string>,
): Promise<ThreadHandoff | undefined> {
  if (!(await claimHandoff(claim))) return undefined;
  let threadId: string;
  try {
    threadId = await start();
  } catch (error) {
    await dropHandoffClaim(claim.idempotencyKey);
    throw error;
  }
  return startedHandoff(claim.idempotencyKey, threadId);
}

export interface ArmedHandoff {
  adopted: boolean;
  undo(): Promise<void>;
}

export async function armHandoff(
  botId: string,
  threadId: string,
  conversationId: string,
  adopt: () => Promise<HandoffInput | undefined>,
): Promise<ArmedHandoff | undefined> {
  const handoff = await findHandoff(botId, threadId);
  if (!handoff) {
    const input = await adopt();
    if (!input) return undefined;
    const row = await recordHandoff(input);
    return { adopted: true, undo: () => forgetHandoff(row.id) };
  }
  const before = await askedFrom(handoff.id, conversationId);
  const restore = async () => {
    if (before !== null) await askedFrom(handoff.id, before);
  };
  if (handoff.status !== "finished") return { adopted: false, undo: restore };
  await reopenHandoff(handoff.id);
  return {
    adopted: false,
    undo: async () => {
      await finishHandoffOnce(handoff.id);
      await restore();
    },
  };
}
