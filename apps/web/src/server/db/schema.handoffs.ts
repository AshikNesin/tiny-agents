import { index, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { id, bool, createdAt, ms } from "./schema.columns";
import { bots } from "./schema";
import type { HandoffStatus } from "../../shared/machines/handoff";
import type { HandoffWorker } from "../../shared/api/handoff-result";

export type HandoffRunKind = "work" | "cancel";

export type SandboxPhase = "preparing" | "working" | "finishing" | "reported" | "stopped";

export const handoffs = sqliteTable(
  "handoffs",
  {
    id: id(),
    botId: text("bot_id")
      .notNull()
      .references(() => bots.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id"),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    title: text("title").notNull(),
    brief: text("brief").notNull(),
    repo: text("repo"),
    status: text("status").$type<HandoffStatus>().notNull(),
    summary: text("summary"),
    question: text("question"),
    threads: text("threads").notNull().default("[]"),
    pullRequests: text("pull_requests").notNull().default("[]"),
    checks: text("checks").notNull().default("[]"),
    verification: text("verification"),
    worker: text("worker").$type<HandoffWorker>().notNull().default("t3"),
    workerNote: text("worker_note"),
    dismissedAt: ms("dismissed_at"),
    dismissedQuestion: text("dismissed_question"),
    createdAt: createdAt(),
    updatedAt: ms("updated_at")
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [
    index("handoffs_bot_idx").on(t.botId, t.createdAt),
    index("handoffs_conversation_idx").on(t.conversationId),
    index("handoffs_status_idx").on(t.status),
  ],
);

export const handoffRuns = sqliteTable(
  "handoff_runs",
  {
    id: id(),
    handoffId: text("handoff_id")
      .notNull()
      .references(() => handoffs.id, { onDelete: "cascade" }),
    kind: text("kind").$type<HandoffRunKind>().notNull().default("work"),
    worker: text("worker").$type<HandoffWorker>().notNull().default("t3"),
    sendKey: text("send_key").notNull().unique(),
    threadId: text("thread_id").notNull(),
    runId: text("run_id").notNull(),
    createdAt: createdAt(),
    report: text("report"),
    settledAt: ms("settled_at"),
    reply: text("reply"),
    deliveredAt: ms("delivered_at"),
  },
  (t) => [
    index("handoff_runs_handoff_idx").on(t.handoffId, t.createdAt),
    index("handoff_runs_settled_idx").on(t.settledAt),
  ],
);

export const sandboxRuns = sqliteTable(
  "sandbox_runs",
  {
    handoffId: text("handoff_id")
      .primaryKey()
      .references(() => handoffs.id, { onDelete: "cascade" }),
    branch: text("branch").notNull(),
    base: text("base"),
    dir: text("dir"),
    conversationId: text("conversation_id"),
    phase: text("phase").$type<SandboxPhase>().notNull(),
    prompt: text("prompt"),
    workStartedAt: ms("work_started_at"),
    removedAt: ms("removed_at"),
    createdAt: createdAt(),
    updatedAt: ms("updated_at")
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [index("sandbox_runs_conversation_idx").on(t.conversationId)],
);

export const sandboxChecks = sqliteTable(
  "sandbox_checks",
  {
    id: id(),
    runId: text("run_id")
      .notNull()
      .references(() => handoffRuns.id, { onDelete: "cascade" }),
    command: text("command").notNull(),
    passed: bool("passed").notNull(),
    output: text("output").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sandbox_checks_run_idx").on(t.runId)],
);

export type HandoffRow = typeof handoffs.$inferSelect;
export type SandboxRunRow = typeof sandboxRuns.$inferSelect;
export type SandboxCheckRow = typeof sandboxChecks.$inferSelect;
export type HandoffRunRow = typeof handoffRuns.$inferSelect;
