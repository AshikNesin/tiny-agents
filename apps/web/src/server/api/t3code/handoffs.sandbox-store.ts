import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { handoffMachine, type HandoffStatus } from "../../../shared/machines/handoff";
import type { WorkerReport } from "../../../shared/api/handoff-result";
import {
  db,
  handoffRuns,
  handoffs,
  sandboxChecks,
  sandboxRuns,
  type HandoffRow,
  type HandoffRunRow,
  type SandboxPhase,
  type SandboxRunRow,
} from "../../db";

const into = (to: HandoffStatus) => inArray(handoffs.status, handoffMachine.sourcesOf(to));

export interface SandboxState {
  handoff: HandoffRow;
  sandbox: SandboxRunRow;
}

export async function sandboxStateOf(handoffId: string): Promise<SandboxState | undefined> {
  const [row] = await db
    .select({ handoff: handoffs, sandbox: sandboxRuns })
    .from(sandboxRuns)
    .innerJoin(handoffs, eq(handoffs.id, sandboxRuns.handoffId))
    .where(eq(sandboxRuns.handoffId, handoffId));
  return row;
}

export async function sandboxOfConversation(
  conversationId: string,
): Promise<SandboxState | undefined> {
  const [row] = await db
    .select({ handoff: handoffs, sandbox: sandboxRuns })
    .from(sandboxRuns)
    .innerJoin(handoffs, eq(handoffs.id, sandboxRuns.handoffId))
    .where(eq(sandboxRuns.conversationId, conversationId));
  return row;
}

export function openSandboxRound(
  handoffId: string,
  round: { sendKey: string; branch: string; prompt: string | null },
): boolean {
  return db.transaction((tx) => {
    const opened = tx
      .insert(handoffRuns)
      .values({
        handoffId,
        worker: "sandbox",
        sendKey: round.sendKey,
        threadId: handoffId,
        runId: round.sendKey,
      })
      .onConflictDoNothing()
      .returning({ id: handoffRuns.id })
      .all();
    if (opened.length === 0) return false;
    const now = new Date();
    tx.insert(sandboxRuns)
      .values({ handoffId, branch: round.branch, phase: "preparing", prompt: round.prompt })
      .onConflictDoUpdate({
        target: sandboxRuns.handoffId,
        set: { phase: "preparing", prompt: round.prompt, workStartedAt: null, updatedAt: now },
      })
      .run();
    tx.update(handoffs)
      .set({
        status: "running",
        question: null,
        ...(round.prompt === null ? { summary: null } : {}),
        updatedAt: now,
      })
      .where(and(eq(handoffs.id, handoffId), into("running")))
      .run();
    return true;
  });
}

export async function openRoundOf(handoffId: string): Promise<HandoffRunRow | undefined> {
  const [run] = await db
    .select()
    .from(handoffRuns)
    .where(
      and(
        eq(handoffRuns.handoffId, handoffId),
        eq(handoffRuns.kind, "work"),
        isNull(handoffRuns.settledAt),
        isNull(handoffRuns.report),
      ),
    )
    .orderBy(desc(handoffRuns.createdAt), desc(handoffRuns.id))
    .limit(1);
  return run;
}

export async function movePhase(
  handoffId: string,
  from: readonly SandboxPhase[],
  to: SandboxPhase,
  more: Partial<Pick<SandboxRunRow, "base" | "dir" | "workStartedAt" | "removedAt">> = {},
): Promise<boolean> {
  const moved = await db
    .update(sandboxRuns)
    .set({ phase: to, ...more, updatedAt: new Date() })
    .where(and(eq(sandboxRuns.handoffId, handoffId), inArray(sandboxRuns.phase, [...from])))
    .returning({ id: sandboxRuns.handoffId });
  return moved.length > 0;
}

export async function setSandboxFacts(
  handoffId: string,
  facts: Partial<Pick<SandboxRunRow, "base" | "dir" | "conversationId" | "removedAt">>,
): Promise<void> {
  await db
    .update(sandboxRuns)
    .set({ ...facts, updatedAt: new Date() })
    .where(eq(sandboxRuns.handoffId, handoffId));
}

export async function failedChecks(runId: string): Promise<number> {
  return db.$count(
    sandboxChecks,
    and(eq(sandboxChecks.runId, runId), eq(sandboxChecks.passed, false)),
  );
}

export async function recordCheck(
  runId: string,
  check: { command: string; passed: boolean; output: string },
): Promise<string> {
  const [row] = await db
    .insert(sandboxChecks)
    .values({ runId, ...check })
    .returning({ id: sandboxChecks.id });
  return row!.id;
}

export function reportRound(handoffId: string, runId: string, report: WorkerReport): boolean {
  return db.transaction((tx) => {
    const moved = tx
      .update(sandboxRuns)
      .set({ phase: "reported", updatedAt: new Date() })
      .where(
        and(
          eq(sandboxRuns.handoffId, handoffId),
          inArray(sandboxRuns.phase, ["preparing", "working", "finishing"]),
        ),
      )
      .returning({ id: sandboxRuns.handoffId })
      .all();
    if (moved.length === 0) return false;
    tx.update(handoffRuns)
      .set({ report: JSON.stringify(report) })
      .where(and(eq(handoffRuns.id, runId), isNull(handoffRuns.settledAt)))
      .run();
    return true;
  });
}

export function stopSandbox(handoffId: string): boolean {
  return db.transaction((tx) => {
    const now = new Date();
    const stopping = tx
      .update(handoffs)
      .set({ status: "stopping", question: null, updatedAt: now })
      .where(and(eq(handoffs.id, handoffId), into("stopping")))
      .returning({ id: handoffs.id })
      .all();
    if (stopping.length === 0) return false;
    tx.update(handoffs)
      .set({ status: "stopped", updatedAt: now })
      .where(and(eq(handoffs.id, handoffId), into("stopped")))
      .run();
    tx.update(handoffRuns)
      .set({ settledAt: now })
      .where(and(eq(handoffRuns.handoffId, handoffId), isNull(handoffRuns.settledAt)))
      .run();
    tx.update(sandboxRuns)
      .set({ phase: "stopped", updatedAt: now })
      .where(eq(sandboxRuns.handoffId, handoffId))
      .run();
    return true;
  });
}

const FINAL: HandoffStatus[] = ["done", "failed", "stopped"];

export async function leftCheckouts(): Promise<SandboxState[]> {
  const rows = await db
    .select({ handoff: handoffs, sandbox: sandboxRuns })
    .from(sandboxRuns)
    .innerJoin(handoffs, eq(handoffs.id, sandboxRuns.handoffId))
    .where(and(isNull(sandboxRuns.removedAt), inArray(handoffs.status, FINAL)))
    .orderBy(asc(sandboxRuns.createdAt));
  if (rows.length === 0) return [];
  const open = await db
    .select({ handoffId: handoffRuns.handoffId })
    .from(handoffRuns)
    .where(
      and(
        inArray(
          handoffRuns.handoffId,
          rows.map((row) => row.handoff.id),
        ),
        isNull(handoffRuns.settledAt),
      ),
    );
  const busy = new Set(open.map((row) => row.handoffId));
  return rows.filter((row) => !busy.has(row.handoff.id));
}
