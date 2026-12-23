import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { bool, createdAt, id, ms } from "./schema.columns";
import type { FixStatus, ProblemState } from "../../shared/machines/self-heal";

export const problems = sqliteTable(
  "self_heal_problems",
  {
    id: id(),
    fingerprint: text("fingerprint").notNull().unique(),
    title: text("title"),
    message: text("message").notNull(),
    place: text("place"),
    urgent: bool("urgent").notNull().default(false),
    count: integer("count").notNull(),
    firstSeenAt: ms("first_seen_at").notNull(),
    lastSeenAt: ms("last_seen_at").notNull(),
    firstBuild: text("first_build"),
    lastBuild: text("last_build"),
    samples: text("samples").notNull(),
    state: text("state").$type<ProblemState>().notNull(),
    toldState: text("told_state").$type<ProblemState>(),
    reason: text("reason"),
    setting: text("setting"),
    byOwner: bool("by_owner").notNull().default(false),
    judgedAt: ms("judged_at"),
    judgedCount: integer("judged_count").notNull().default(0),
    reviewAt: ms("review_at"),
    attempts: integer("attempts").notNull().default(0),
  },
  (t) => [index("self_heal_problems_state_idx").on(t.state, t.lastSeenAt)],
);

export const problemFixes = sqliteTable(
  "self_heal_fixes",
  {
    id: id(),
    problemId: text("problem_id")
      .notNull()
      .references(() => problems.id, { onDelete: "cascade" }),
    brief: text("brief").notNull(),
    status: text("status").$type<FixStatus>().notNull(),
    toldStatus: text("told_status").$type<FixStatus>(),
    threadId: text("thread_id"),
    threadLink: text("thread_link"),
    runId: text("run_id"),
    runStartedAt: ms("run_started_at"),
    sentBuild: text("sent_build"),
    report: text("report"),
    checkedAt: ms("checked_at"),
    summary: text("summary"),
    question: text("question"),
    settledAt: ms("settled_at"),
    watchUntil: ms("watch_until"),
    createdAt: createdAt(),
  },
  (t) => [
    index("self_heal_fixes_problem_idx").on(t.problemId, t.createdAt),
    index("self_heal_fixes_status_idx").on(t.status),
  ],
);

export type ProblemRow = typeof problems.$inferSelect;
export type ProblemFixRow = typeof problemFixes.$inferSelect;
