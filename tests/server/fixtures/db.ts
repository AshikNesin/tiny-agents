import {
  bots,
  db,
  botChats,
  botConnections,
  assistants,
  botGuests,
  guests,
  botMessages,
  botReleases,
  botSkills,
  connections,
  jobs,
  llmCalls,
  memories,
  memoryPages,
  memoryRevisions,
  routineRuns,
  routines,
  handoffRuns,
  sandboxChecks,
  sandboxRuns,
  handoffs,
  skills,
  tasks,
  askSnoozes,
  uploads,
  vaultAuditEvents,
  vaultItems,
  vaultValues,
} from "../../../apps/web/src/server/db";
import { TEST_MODEL, currentAppRuntime } from "./runtime";
import { sql } from "drizzle-orm";

let seeded = 0;
let nextFakeConversation = 1_000;

export type SeededBot = typeof bots.$inferSelect;

export async function seedBot(
  overrides: Partial<typeof bots.$inferInsert> = {},
): Promise<SeededBot> {
  seeded += 1;
  const current = currentAppRuntime();
  const modelId = overrides.modelId ?? (current?.kind === "real" ? TEST_MODEL : "m1");
  const conversationId =
    overrides.conversationId ??
    (current?.kind === "real"
      ? String(
          await current.runtime.createConversation({
            modelId,
            systemPrompt: overrides.systemPrompt ?? "",
          }),
        )
      : String(nextFakeConversation++));
  const [bot] = await db
    .insert(bots)
    .values({ name: `Bot ${seeded}`, ...overrides, modelId, conversationId })
    .returning();
  return bot!;
}

export async function resetAppTables(): Promise<void> {
  await db.delete(sandboxChecks);
  await db.delete(sandboxRuns);
  await db.delete(handoffRuns);
  await db.delete(handoffs);
  await db.delete(routineRuns);
  await db.delete(routines);
  await db.delete(botMessages);
  await db.delete(botChats);
  await db.delete(botSkills);
  await db.delete(botConnections);
  await db.delete(memories);
  await db.delete(memoryRevisions);
  await db.delete(memoryPages);
  await db.delete(llmCalls);
  await db.delete(uploads);
  await db.delete(jobs);
  await db.delete(skills);
  await db.delete(connections);
  await db.delete(vaultAuditEvents);
  await db.delete(vaultItems);
  await db.delete(vaultValues);
  await db.delete(tasks);
  await db.delete(askSnoozes);
  await db.delete(botGuests);
  await db.delete(guests);
  await db.delete(assistants);
  await db.delete(bots);
  await db.delete(botReleases);
}

export async function whileTableIsMissing<T>(table: string, work: () => Promise<T>): Promise<T> {
  db.run(sql.raw(`ALTER TABLE ${table} RENAME TO ${table}_missing`));
  try {
    return await work();
  } finally {
    db.run(sql.raw(`ALTER TABLE ${table}_missing RENAME TO ${table}`));
  }
}

export async function seedRoutineRun(
  routine: typeof routines.$inferInsert,
  conversationId: string | number,
  status: typeof routineRuns.$inferInsert.status = "running",
) {
  const [row] = await db.insert(routines).values(routine).returning();
  const scheduledFor = new Date("2026-10-21T03:30:00.000Z");
  await db.insert(routineRuns).values({
    routineId: row!.id,
    scheduledFor,
    status,
    requestId: `routine:${row!.id}:${scheduledFor.toISOString()}`,
    conversationId: String(conversationId),
  });
  return row!;
}
