import { and, asc, desc, eq, gte, inArray, isNotNull, lt, lte, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { parseJson, schemaFor } from "@tiny-agents/std";
import {
  fixMachine,
  OPEN_FIX_STATES,
  problemMachine,
  type FixStatus,
} from "../../../shared/machines/self-heal";
import type { ProblemState } from "../../../shared/machines/self-heal";
import type { WorkerReport } from "../../../shared/api/handoff-result";
import type { OwnerVerdict } from "../contract";
import {
  db,
  problemFixes,
  problems,
  type ProblemFixRow,
  type ProblemRow,
} from "../../../server/db";
import { workerReportShape } from "../../t3code/server/public";
import { newestSamples, type Pending, type Sample } from "./self-heal.catch";

const HOUR_MS = 60 * 60_000;
const DAY_MS = 24 * HOUR_MS;
const SETUP_QUIET_MS = 7 * DAY_MS;
const KEEP_CLOSED_MS = 30 * DAY_MS;
const EXAMPLES = 10;
const LISTED = 100;
const NEARBY = 5;

export const TRIES = 2;

const sampleSchema = schemaFor<Sample>()(
  z.object({
    at: z.number(),
    level: z.string(),
    build: z.string().nullable(),
    text: z.string(),
    error: z.string().optional(),
    stack: z.string().optional(),
    fields: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  }),
);

export const samplesOf = (row: ProblemRow): Sample[] =>
  parseJson("self-heal samples", row.samples, z.array(sampleSchema));

export const reportOf = (fix: ProblemFixRow): WorkerReport | undefined =>
  fix.report === null ? undefined : parseJson("self-heal report", fix.report, workerReportShape);

export const titleOf = (row: ProblemRow): string => row.title ?? row.message.slice(0, 90);

const into = (to: ProblemState) => inArray(problems.state, problemMachine.sourcesOf(to));

const afterReturn = (attempts: number): ProblemState => (attempts < TRIES ? "queued" : "gave_up");

const BACK = "It came back after the fix went live.";

function returned(
  row: ProblemRow,
  watching: boolean,
  at: number,
): { state: ProblemState; reason?: string; toldState?: null } {
  const fixed = row.state === "resolved" || row.state === "unproven";
  if (fixed || (row.state === "verifying" && watching)) {
    return { state: afterReturn(row.attempts), reason: BACK };
  }
  const quiet = at - row.lastSeenAt.getTime();
  if (row.state === "setup" && quiet >= SETUP_QUIET_MS) return { state: "new", toldState: null };
  return { state: row.state };
}

export function saveCaught(batch: readonly Pending[]): void {
  db.transaction((tx) => {
    for (const one of batch) {
      const seen = {
        lastSeenAt: new Date(one.lastAt),
        lastBuild: one.sample.build,
      };
      const row = tx.select().from(problems).where(eq(problems.fingerprint, one.fingerprint)).get();
      if (!row) {
        tx.insert(problems)
          .values({
            ...seen,
            fingerprint: one.fingerprint,
            message: one.message,
            place: one.place,
            urgent: one.urgent,
            count: one.count,
            firstSeenAt: new Date(one.firstAt),
            firstBuild: one.sample.build,
            samples: JSON.stringify(one.samples),
            state: "new",
          })
          .run();
        continue;
      }
      const watched = tx
        .select({ id: problemFixes.id })
        .from(problemFixes)
        .where(
          and(
            eq(problemFixes.problemId, row.id),
            eq(problemFixes.status, "done"),
            isNotNull(problemFixes.watchUntil),
          ),
        )
        .orderBy(desc(problemFixes.createdAt))
        .get();
      tx.update(problems)
        .set({
          ...seen,
          ...returned(row, watched !== undefined, one.lastAt),
          urgent: row.urgent || one.urgent,
          count: row.count + one.count,
          samples: JSON.stringify(newestSamples(samplesOf(row), one.samples)),
        })
        .where(eq(problems.id, row.id))
        .run();
    }
  });
}

type ProblemChange = Partial<
  Pick<
    typeof problems.$inferInsert,
    | "title"
    | "reason"
    | "setting"
    | "byOwner"
    | "judgedAt"
    | "judgedCount"
    | "reviewAt"
    | "attempts"
    | "toldState"
  >
>;

export async function moveProblem(
  id: string,
  state: ProblemState,
  change: ProblemChange = {},
): Promise<boolean> {
  const moved = await db
    .update(problems)
    .set({ ...change, state })
    .where(and(eq(problems.id, id), into(state)))
    .returning({ id: problems.id });
  return moved.length > 0;
}

export async function fileVerdict(
  id: string,
  state: ProblemState,
  change: ProblemChange,
): Promise<void> {
  await db
    .update(problems)
    .set({ ...change, state })
    .where(and(eq(problems.id, id), eq(problems.state, "new")));
}

export async function problemById(id: string): Promise<ProblemRow | undefined> {
  return db.query.problems.findFirst({ where: eq(problems.id, id) });
}

export async function problemByFingerprint(fingerprint: string): Promise<ProblemRow | undefined> {
  return db.query.problems.findFirst({ where: eq(problems.fingerprint, fingerprint) });
}

export async function seenSince(since: Date, except: string): Promise<ProblemRow[]> {
  return db
    .select()
    .from(problems)
    .where(and(gte(problems.lastSeenAt, since), ne(problems.fingerprint, except)))
    .orderBy(desc(problems.lastSeenAt))
    .limit(NEARBY);
}

export async function unjudged(limit: number): Promise<ProblemRow[]> {
  return db
    .select()
    .from(problems)
    .where(eq(problems.state, "new"))
    .orderBy(desc(problems.urgent), desc(problems.count), asc(problems.id))
    .limit(limit);
}

export async function urgentSince(before: Date): Promise<boolean> {
  const row = await db.query.problems.findFirst({
    where: and(
      eq(problems.state, "new"),
      eq(problems.urgent, true),
      lte(problems.lastSeenAt, before),
    ),
    columns: { id: true },
  });
  return row !== undefined;
}

export async function reviewTemporary(now: Date): Promise<void> {
  const due = and(eq(problems.state, "watching"), lte(problems.reviewAt, now));
  await db
    .update(problems)
    .set({ state: "new" })
    .where(and(due, sql`${problems.count} > ${problems.judgedCount}`));
  await db.update(problems).set({ state: "expected", reason: "It passed on its own." }).where(due);
}

export async function corrections(): Promise<ProblemRow[]> {
  return db
    .select()
    .from(problems)
    .where(eq(problems.byOwner, true))
    .orderBy(desc(problems.judgedAt))
    .limit(EXAMPLES);
}

export async function decide(row: ProblemRow, verdict: OwnerVerdict, now: Date): Promise<boolean> {
  const again = verdict === "queued" && row.attempts >= TRIES;
  const change: ProblemChange = {
    byOwner: true,
    judgedAt: now,
    judgedCount: row.count,
    reason: "You decided this.",
    setting: null,
    toldState: verdict,
    reviewAt: verdict === "watching" ? new Date(now.getTime() + 2 * HOUR_MS) : null,
    ...(again ? { attempts: TRIES - 1 } : {}),
  };
  if (row.state === verdict) {
    await db.update(problems).set(change).where(eq(problems.id, row.id));
    return true;
  }
  return moveProblem(row.id, verdict, change);
}

export async function nextToSend(): Promise<ProblemRow | undefined> {
  return db.query.problems.findFirst({
    where: eq(problems.state, "queued"),
    orderBy: [desc(problems.urgent), desc(problems.count), asc(problems.id)],
  });
}

export async function fixesSince(since: Date): Promise<number> {
  return db.$count(problemFixes, gte(problemFixes.createdAt, since));
}

export function claimFix(row: ProblemRow, brief: string, build: string | null): ProblemFixRow {
  return db.transaction((tx) => {
    const claimed = tx
      .update(problems)
      .set({ state: "fixing", attempts: row.attempts + 1, toldState: null })
      .where(and(eq(problems.id, row.id), into("fixing")))
      .returning({ id: problems.id })
      .all();
    if (claimed.length === 0) throw new Error("The problem moved on before its fix was sent");
    return tx
      .insert(problemFixes)
      .values({ problemId: row.id, brief, status: "sending", sentBuild: build })
      .returning()
      .get();
  });
}

export interface OpenFix {
  fix: ProblemFixRow;
  problem: ProblemRow;
}

export async function openFixes(): Promise<OpenFix[]> {
  return db
    .select({ fix: problemFixes, problem: problems })
    .from(problemFixes)
    .innerJoin(problems, eq(problems.id, problemFixes.problemId))
    .where(inArray(problemFixes.status, [...OPEN_FIX_STATES]))
    .orderBy(asc(problemFixes.createdAt), asc(problemFixes.id));
}

export async function moveFix(
  id: string,
  status: FixStatus,
  change: Partial<typeof problemFixes.$inferInsert> = {},
): Promise<boolean> {
  const moved = await db
    .update(problemFixes)
    .set({ ...change, status })
    .where(and(eq(problemFixes.id, id), inArray(problemFixes.status, fixMachine.sourcesOf(status))))
    .returning({ id: problemFixes.id });
  return moved.length > 0;
}

export async function noteFix(
  id: string,
  change: Partial<
    Pick<typeof problemFixes.$inferInsert, "report" | "checkedAt" | "watchUntil" | "toldStatus">
  >,
): Promise<void> {
  await db.update(problemFixes).set(change).where(eq(problemFixes.id, id));
}

export async function fixById(id: string): Promise<ProblemFixRow | undefined> {
  return db.query.problemFixes.findFirst({ where: eq(problemFixes.id, id) });
}

export async function fixesOf(problemIds: readonly string[]): Promise<ProblemFixRow[]> {
  if (problemIds.length === 0) return [];
  return db
    .select()
    .from(problemFixes)
    .where(inArray(problemFixes.problemId, [...problemIds]))
    .orderBy(asc(problemFixes.createdAt), asc(problemFixes.id));
}

export async function verifying(): Promise<OpenFix[]> {
  const rows = await db.select().from(problems).where(eq(problems.state, "verifying"));
  const fixes = await fixesOf(rows.map((row) => row.id));
  return rows.flatMap((problem) => {
    const fix = fixes.findLast((one) => one.problemId === problem.id && one.status === "done");
    return fix ? [{ fix, problem }] : [];
  });
}

const TOLD: readonly ProblemState[] = ["setup", "unsure", "gave_up", "resolved", "unproven"];

export async function untold(): Promise<ProblemRow[]> {
  return db
    .select()
    .from(problems)
    .where(
      and(inArray(problems.state, [...TOLD]), sql`${problems.toldState} is not ${problems.state}`),
    )
    .orderBy(asc(problems.lastSeenAt));
}

export async function markTold(rows: readonly ProblemRow[]): Promise<void> {
  for (const row of rows) {
    await db.update(problems).set({ toldState: row.state }).where(eq(problems.id, row.id));
  }
}

export async function listProblems(): Promise<ProblemRow[]> {
  return db
    .select()
    .from(problems)
    .orderBy(desc(problems.lastSeenAt), desc(problems.id))
    .limit(LISTED);
}

const PRUNED: ProblemState[] = [
  "new",
  "expected",
  "watching",
  "setup",
  "unsure",
  "resolved",
  "unproven",
];

export async function prune(now: Date): Promise<void> {
  const old = new Date(now.getTime() - KEEP_CLOSED_MS);
  await db
    .delete(problems)
    .where(
      and(
        lt(problems.lastSeenAt, old),
        eq(problems.byOwner, false),
        inArray(problems.state, PRUNED),
      ),
    );
}
