import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lte, notInArray } from "drizzle-orm";
import { z } from "zod";
import { schemaFor } from "@tiny-agents/std";
import type { HandoffStatus } from "../../../shared/machines/handoff";
import type {
  CheckClaim,
  HandoffThread,
  HandoffWorker,
  HandoffVerification,
  PullClaim,
  WorkerReport,
} from "../../../shared/api/handoff-result";
import {
  db,
  handoffRuns,
  handoffs,
  transition,
  type HandoffRow,
  type HandoffRunRow,
} from "../../../server/db";

const Thread = z.object({ link: z.string(), threadId: z.string() });
const Pull = z
  .object({
    url: z.string(),
    merged: z.boolean().optional(),
    state: z.string().optional(),
  })
  .transform((pull): PullClaim => ({
    url: pull.url,
    merged: pull.merged ?? pull.state === "merged",
  }));
const Check = z.object({ command: z.string(), passed: z.boolean() });
const Facts = z.object({
  url: z.string(),
  state: z.enum(["open", "draft", "merged", "closed"]),
  headSha: z.string(),
  ci: z.enum(["green", "red", "pending", "none"]),
  autoMerge: z.boolean(),
});
const Verification = schemaFor<HandoffVerification>()(
  z.discriminatedUnion("state", [
    z.object({ state: z.literal("checking"), checkedAt: z.number(), pulls: z.array(Facts) }),
    z.object({ state: z.literal("checked"), checkedAt: z.number(), pulls: z.array(Facts) }),
    z.object({ state: z.literal("unchecked"), checkedAt: z.number(), reason: z.string() }),
  ]),
);
export const workerReportShape = schemaFor<WorkerReport>()(
  z.object({
    status: z.enum(["done", "failed", "needs_user"]),
    summary: z.string(),
    question: z.string().optional(),
    threads: z.array(Thread),
    pullRequests: z.array(z.object({ url: z.string(), merged: z.boolean() })),
    checks: z.array(Check),
  }),
);

function jsonOf<S extends z.ZodType>(text: string | null, shape: S): z.infer<S> | undefined {
  if (text === null) return undefined;
  try {
    const parsed = shape.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

export const threadsOf = (row: HandoffRow): HandoffThread[] =>
  jsonOf(row.threads, z.array(Thread)) ?? [];
export const pullsOf = (row: HandoffRow): PullClaim[] =>
  jsonOf(row.pullRequests, z.array(Pull)) ?? [];
export const checksOf = (row: HandoffRow): CheckClaim[] => jsonOf(row.checks, z.array(Check)) ?? [];
export const verificationOf = (row: HandoffRow): HandoffVerification | null =>
  jsonOf(row.verification, Verification) ?? null;
export const reportOf = (run: HandoffRunRow): WorkerReport | undefined =>
  jsonOf(run.report, workerReportShape);

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export function markRunning(tx: Tx, id: string, round: { first: boolean }): void {
  transition(tx, handoffs, "running", eq(handoffs.id, id), {
    question: null,
    ...(round.first ? { summary: null } : {}),
    updatedAt: new Date(),
  });
}

export function closeForStop(tx: Tx, id: string): boolean {
  const stopping = transition(tx, handoffs, "stopping", eq(handoffs.id, id), {
    question: null,
    updatedAt: new Date(),
  });
  if (!stopping) return false;
  tx.update(handoffRuns)
    .set({ settledAt: new Date() })
    .where(and(eq(handoffRuns.handoffId, id), isNull(handoffRuns.settledAt)))
    .run();
  return true;
}

export function markStopped(tx: Tx, id: string): void {
  transition(tx, handoffs, "stopped", eq(handoffs.id, id), { updatedAt: new Date() });
}

export interface HandoffClaim {
  botId: string;
  conversationId: string;
  idempotencyKey: string;
  title: string;
  brief: string;
  repo?: string;
  worker?: HandoffWorker;
  workerNote?: string | null;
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
    .values({
      ...claim,
      repo: claim.repo ?? null,
      worker: claim.worker ?? "t3",
      workerNote: claim.workerNote ?? null,
      status: "starting",
    })
    .onConflictDoNothing();
  const row = await handoffByKey(claim.idempotencyKey);
  if (!row) throw new Error("A hand-off row is missing right after it was written");
  return row;
}

export async function markUnsent(id: string, reason: string): Promise<void> {
  transition(db, handoffs, "unsent", eq(handoffs.id, id), {
    summary: reason,
    updatedAt: new Date(),
  });
}

export async function dropUnsentBefore(before: Date, reason: string): Promise<HandoffRow[]> {
  const stale = await db
    .select()
    .from(handoffs)
    .where(and(eq(handoffs.status, "unsent"), lte(handoffs.createdAt, before)));
  return stale.filter((row) =>
    transition(
      db,
      handoffs,
      "failed",
      and(eq(handoffs.id, row.id), eq(handoffs.status, "unsent")),
      {
        summary: reason,
        updatedAt: new Date(),
      },
    ),
  );
}

export async function unsentSince(since: Date): Promise<HandoffRow[]> {
  return db
    .select()
    .from(handoffs)
    .where(and(eq(handoffs.status, "unsent"), gt(handoffs.createdAt, since)))
    .orderBy(asc(handoffs.createdAt), asc(handoffs.id));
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
    markRunning(tx, handoffId, { first: run.sendKey === handoffId });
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

export function holdReport(
  runId: string,
  report: WorkerReport,
  verification: HandoffVerification,
): void {
  db.transaction((tx) => {
    const run = tx.select().from(handoffRuns).where(eq(handoffRuns.id, runId)).get();
    if (!run || run.settledAt) return;
    tx.update(handoffRuns)
      .set({ report: JSON.stringify(report) })
      .where(eq(handoffRuns.id, runId))
      .run();
    tx.update(handoffs)
      .set({ verification: JSON.stringify(verification), updatedAt: new Date() })
      .where(eq(handoffs.id, run.handoffId))
      .run();
  });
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

export interface Settlement {
  status: "done" | "failed" | "needs_user";
  summary: string;
  question: string | null;
  report: WorkerReport | null;
  verification: HandoffVerification | null;
  reply: string;
}

function stillDismissed(
  handoff: HandoffRow,
  question: string | null,
  report: WorkerReport | null,
): boolean {
  if (handoff.dismissedAt === null) return false;
  if (question !== null && question !== handoff.dismissedQuestion) return false;
  const known = new Set(pullsOf(handoff).map((pull) => pull.url));
  return (report?.pullRequests ?? []).every((pull) => known.has(pull.url));
}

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
    const status: HandoffStatus = waiting.length > 0 ? "running" : settlement.status;
    const { report } = settlement;
    const question = status === "needs_user" ? settlement.question || settlement.summary : null;
    const facts = {
      summary: settlement.summary,
      question,
      ...(!stillDismissed(handoff, question, report) && {
        dismissedAt: null,
        dismissedQuestion: null,
      }),
      ...(report && {
        threads: JSON.stringify(merged(threadsOf(handoff), report.threads, (t) => t.threadId)),
        pullRequests: JSON.stringify(merged(pullsOf(handoff), report.pullRequests, (p) => p.url)),
        checks: JSON.stringify(report.checks),
      }),
      ...(settlement.verification && {
        verification: JSON.stringify(settlement.verification),
      }),
    };
    const notStopped = and(
      eq(handoffs.id, handoff.id),
      notInArray(handoffs.status, ["stopping", "stopped"]),
    );
    tx.update(handoffs)
      .set({ ...facts, updatedAt: now })
      .where(notStopped)
      .run();
    transition(tx, handoffs, status, notStopped);
    return tx.select().from(handoffs).where(eq(handoffs.id, handoff.id)).get();
  });
}

export async function dismissHandoff(id: string): Promise<boolean> {
  const handoff = await handoffById(id);
  if (handoff?.status !== "needs_user") return false;
  const dismissed = await db
    .update(handoffs)
    .set({ dismissedAt: new Date(), dismissedQuestion: handoff.question })
    .where(and(eq(handoffs.id, id), eq(handoffs.status, "needs_user")))
    .returning({ id: handoffs.id });
  return dismissed.length > 0;
}

export function stoppingHandoff(
  id: string,
  cancel: { sendKey: string; threadId: string; runId: string },
): boolean {
  return db.transaction((tx) => {
    if (!closeForStop(tx, id)) return false;
    tx.insert(handoffRuns)
      .values({ handoffId: id, kind: "cancel", ...cancel })
      .onConflictDoNothing()
      .run();
    return true;
  });
}

export function settleStop(runId: string): HandoffRow | undefined {
  return db.transaction((tx) => {
    const settled = tx
      .update(handoffRuns)
      .set({ settledAt: new Date() })
      .where(and(eq(handoffRuns.id, runId), isNull(handoffRuns.settledAt)))
      .returning({ handoffId: handoffRuns.handoffId })
      .all();
    const handoffId = settled[0]?.handoffId;
    if (!handoffId) return undefined;
    markStopped(tx, handoffId);
    return tx.select().from(handoffs).where(eq(handoffs.id, handoffId)).get();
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
