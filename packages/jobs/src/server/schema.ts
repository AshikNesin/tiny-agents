import {
  customType,
  sqliteTable,
  integer,
  text,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import type { JobState } from "../lifecycle";

const jsonText = customType<{ data: unknown; driverData: string }>({
  dataType: () => "text",
  toDriver: (value) => JSON.stringify(value),
  fromDriver: (stored) => {
    try {
      return JSON.parse(stored);
    } catch {
      return stored;
    }
  },
});

export const jobs = sqliteTable(
  "jobs",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    data: jsonText("data"),
    state: text("state").$type<JobState>().notNull().default("created"),
    priority: integer("priority").notNull().default(0),
    retryLimit: integer("retry_limit").notNull().default(0),
    retryCount: integer("retry_count").notNull().default(0),
    retryDelay: integer("retry_delay").notNull().default(0),
    runAt: integer("run_at", { mode: "timestamp_ms" }).notNull(),
    startedAt: integer("started_at", { mode: "timestamp_ms" }),
    completedAt: integer("completed_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
    output: jsonText("output"),
    error: text("error"),
    singletonKey: text("singleton_key"),
  },
  (table) => [
    index("jobs_state_run_at_idx").on(table.state, table.runAt),
    index("jobs_state_completed_at_idx").on(table.state, table.completedAt),
    index("jobs_name_idx").on(table.name),
    index("jobs_created_at_idx").on(table.createdAt),

    uniqueIndex("jobs_singleton_idx")
      .on(table.name, table.singletonKey)
      .where(sql`${table.state} IN ('created', 'active')`),
  ],
);

export const jobSchedules = sqliteTable("job_schedules", {
  name: text("name").primaryKey(),
  cron: text("cron").notNull(),
  data: jsonText("data"),
  timezone: text("timezone"),
  lastRunAt: integer("last_run_at", { mode: "timestamp_ms" }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date())
    .$onUpdateFn(() => new Date()),
});

export const jobLogs = sqliteTable(
  "job_logs",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    jobId: text("job_id").notNull(),
    jobName: text("job_name"),
    level: text("level").notNull(),
    message: text("message").notNull(),
    data: jsonText("data"),
    timestamp: integer("timestamp", { mode: "timestamp_ms" })
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (table) => [index("job_logs_job_id_idx").on(table.jobId)],
);

export type Job = typeof jobs.$inferSelect;
export type NewJob = typeof jobs.$inferInsert;
export type JobSchedule = typeof jobSchedules.$inferSelect;
export type JobLog = typeof jobLogs.$inferSelect;
