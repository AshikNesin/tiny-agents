import { index, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { id, createdAt, ms } from "./schema.columns";
import { bots } from "./schema";
import type { HandoffStatus } from "../../shared/machines/handoff";

export type HandoffRunKind = "work" | "cancel";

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

export type HandoffRow = typeof handoffs.$inferSelect;
export type HandoffRunRow = typeof handoffRuns.$inferSelect;
