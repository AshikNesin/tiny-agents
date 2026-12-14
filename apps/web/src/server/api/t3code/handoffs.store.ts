import { and, asc, desc, eq, inArray, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";
import type { OrchestratorOutput } from "@tiny-agents/t3code";
import { handoffMachine, type HandoffStatus } from "../../../shared/machines/handoff";
import type { HandoffPullRequest, HandoffThread } from "../../../shared/api/t3code";
import { db, handoffRuns, handoffs, type HandoffRow, type HandoffRunRow } from "../../db";

const Threads = z.array(z.object({ link: z.string(), threadId: z.string() }));
const Pulls = z.array(
  z.object({ url: z.string(), state: z.enum(["open", "draft", "merged", "closed"]) }),
);

function listOf<T>(text: string, shape: z.ZodType<T[]>): T[] {
  try {
    const parsed = shape.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export const threadsOf = (row: HandoffRow): HandoffThread[] => listOf(row.threads, Threads);
export const pullsOf = (row: HandoffRow): HandoffPullRequest[] => listOf(row.pullRequests, Pulls);

const into = (to: HandoffStatus) => inArray(handoffs.status, handoffMachine.sourcesOf(to));

export interface HandoffClaim {
  botId: string;
  conversationId: string;
  idempotencyKey: string;
  title: string;
  brief: string;
  repo?: string;
}

export async function handoffByKey(key: string): Promise<HandoffRow | undefined> {
  return db.query.handoffs.findFirst({ where: eq(handoffs.idempotencyKey, key) });
}

export async function handoffById(id: string): Promise<HandoffRow | undefined> {
  return db.query.handoffs.findFirst({ where: eq(handoffs.id, id) });
}

export async function claimHandoff(claim: HandoffClaim): Promise<HandoffRow> {
  await db
    .insert(handoffs)
    .values({ ...claim, repo: claim.repo ?? null, status: "starting" })
    .onConflictDoNothing();
  const row = await handoffByKey(claim.idempotencyKey);
  if (!row) throw new Error("A hand-off row is missing right after it was written");
  return row;
}

export async function markUnsent(id: string, reason: string): Promise<void> {
  await db
    .update(handoffs)
    .set({ status: "unsent", summary: reason, updatedAt: new Date() })
    .where(and(eq(handoffs.id, id), into("unsent")));
}

export function recordRun(
  handoffId: string,
  run: { sendKey: string; threadId: string; runId: string },
): void {
  db.transaction((tx) => {
    tx.insert(handoffRuns)
      .values({ handoffId, ...run })
      .onConflictDoNothing()
      .run();
    tx.update(handoffs)
      .set({ status: "running", question: null, updatedAt: new Date() })
      .where(and(eq(handoffs.id, handoffId), into("running")))
      .run();
  });
}

export async function runBySendKey(sendKey: string): Promise<HandoffRunRow | undefined> {
  return db.query.handoffRuns.findFirst({ where: eq(handoffRuns.sendKey, sendKey) });
}

export async function runsOf(handoffId: string): Promise<HandoffRunRow[]> {
  return db
    .select()
    .from(handoffRuns)
    .where(eq(handoffRuns.handoffId, handoffId))
    .orderBy(asc(handoffRuns.createdAt), asc(handoffRuns.id));
}

export interface OpenRun {
  run: HandoffRunRow;
  handoff: HandoffRow;
}

export async function openRuns(): Promise<OpenRun[]> {
  return db
    .select({ run: handoffRuns, handoff: handoffs })
    .from(handoffRuns)
    .innerJoin(handoffs, eq(handoffs.id, handoffRuns.handoffId))
    .where(isNull(handoffRuns.settledAt))
    .orderBy(asc(handoffRuns.createdAt), asc(handoffRuns.id));
}

function merged<T>(before: T[], after: T[], key: (item: T) => string): T[] {
  const byKey = new Map(before.map((item) => [key(item), item]));
  for (const item of after) byKey.set(key(item), item);
  return [...byKey.values()];
}

export type Settlement =
  | { kind: "output"; output: OrchestratorOutput; reply: string }
  | { kind: "lost"; note: string; reply: string };

export function settleRun(runId: string, settlement: Settlement): HandoffRow | undefined {
  return db.transaction((tx) => {
    const run = tx.select().from(handoffRuns).where(eq(handoffRuns.id, runId)).get();
    if (!run || run.settledAt) return undefined;
    const handoff = tx.select().from(handoffs).where(eq(handoffs.id, run.handoffId)).get();
    if (!handoff) return undefined;
    const now = new Date();
    tx.update(handoffRuns)
      .set({ settledAt: now, reply: settlement.reply })
      .where(eq(handoffRuns.id, runId))
      .run();
    const waiting = tx
      .select({ id: handoffRuns.id })
      .from(handoffRuns)
      .where(and(eq(handoffRuns.handoffId, handoff.id), isNull(handoffRuns.settledAt)))
      .all();
    const status: HandoffStatus =
      waiting.length > 0
        ? "running"
        : settlement.kind === "lost"
          ? "failed"
          : settlement.output.status;
    const facts =
      settlement.kind === "lost"
        ? { summary: settlement.note, question: null }
        : {
            summary: settlement.output.summary,
            question:
              status === "needs_user"
                ? settlement.output.question?.trim() || settlement.output.summary
                : null,
            threads: JSON.stringify(
              merged(threadsOf(handoff), settlement.output.threads, (t) => t.threadId),
            ),
            pullRequests: JSON.stringify(
              merged(pullsOf(handoff), settlement.output.pullRequests, (p) => p.url),
            ),
          };
    tx.update(handoffs)
      .set({ ...facts, status, updatedAt: now })
      .where(eq(handoffs.id, handoff.id))
      .run();
    return tx.select().from(handoffs).where(eq(handoffs.id, handoff.id)).get();
  });
}

export function stopHandoff(id: string): boolean {
  return db.transaction((tx) => {
    const stopped = tx
      .update(handoffs)
      .set({ status: "stopped", question: null, updatedAt: new Date() })
      .where(and(eq(handoffs.id, id), into("stopped")))
      .returning({ id: handoffs.id })
      .all();
    if (stopped.length === 0) return false;
    tx.update(handoffRuns)
      .set({ settledAt: new Date() })
      .where(and(eq(handoffRuns.handoffId, id), isNull(handoffRuns.settledAt)))
      .run();
    return true;
  });
}

export interface OwedReply {
  runId: string;
  handoff: HandoffRow;
  reply: string;
}

export async function owedReplies(): Promise<OwedReply[]> {
  const rows = await db
    .select({ run: handoffRuns, handoff: handoffs })
    .from(handoffRuns)
    .innerJoin(handoffs, eq(handoffs.id, handoffRuns.handoffId))
    .where(
      and(
        isNotNull(handoffRuns.settledAt),
        isNotNull(handoffRuns.reply),
        isNull(handoffRuns.deliveredAt),
      ),
    )
    .orderBy(asc(handoffRuns.settledAt), asc(handoffRuns.id));
  return rows.flatMap(({ run, handoff }) =>
    run.reply === null ? [] : [{ runId: run.id, handoff, reply: run.reply }],
  );
}

export async function markReplyDelivered(runId: string): Promise<void> {
  await db.update(handoffRuns).set({ deliveredAt: new Date() }).where(eq(handoffRuns.id, runId));
}

export async function handoffsOfBot(botId: string, limit = 20): Promise<HandoffRow[]> {
  return db
    .select()
    .from(handoffs)
    .where(eq(handoffs.botId, botId))
    .orderBy(desc(handoffs.createdAt), desc(handoffs.id))
    .limit(limit);
}

export async function handoffsOfConversations(conversations: string[]): Promise<HandoffRow[]> {
  if (conversations.length === 0) return [];
  return db
    .select()
    .from(handoffs)
    .where(inArray(handoffs.conversationId, conversations))
    .orderBy(asc(handoffs.createdAt), asc(handoffs.id));
}

export async function recentHandoffs(limit = 50): Promise<HandoffRow[]> {
  return db
    .select()
    .from(handoffs)
    .orderBy(desc(handoffs.createdAt), desc(handoffs.id))
    .limit(limit);
}
