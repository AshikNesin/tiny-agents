import { z } from "zod";
import { defineContract, json } from "@groot/core/contract";
import type { JobState } from "../lifecycle";
import type { Job as JobRow, JobLog as JobLogRow, JobSchedule as JobScheduleRow } from "./schema";

type Columns<Row> = Record<keyof Row, z.ZodType>;

const MAX_RETRIES = 100;
const MAX_DELAY_SECONDS = 365 * 24 * 60 * 60;
const MAX_PRIORITY = 1_000_000;
const MAX_BULK_RERUN = 500;
export const MAX_JOB_LOGS = 500;

const seconds = z.coerce.number<number>().int().min(0).max(MAX_DELAY_SECONDS);

const sendOptionsSchema = z
  .object({
    retryLimit: z.coerce.number<number>().int().min(0).max(MAX_RETRIES).optional(),
    retryDelaySeconds: seconds.optional(),
    priority: z.coerce.number<number>().int().min(-MAX_PRIORITY).max(MAX_PRIORITY).optional(),
    delaySeconds: seconds.optional(),
    singletonKey: z.string().min(1).optional(),
  })
  .optional();
export type AddJobOptions = NonNullable<z.infer<typeof sendOptionsSchema>>;

const scheduleOptionsSchema = z
  .object({
    timezone: z.string().min(1).optional(),
  })
  .optional();
export type ScheduleJobOptions = NonNullable<z.infer<typeof scheduleOptionsSchema>>;

const payload = z.custom<z.JSONType>().optional();

export const createJobSchema = z.object({
  jobName: z.string().min(1),
  data: payload,
  options: sendOptionsSchema,
});

export const scheduleJobSchema = z.object({
  jobName: z.string().min(1),
  cron: z.string().min(1),
  data: payload,
  options: scheduleOptionsSchema,
});

export const bulkRerunSchema = z.object({
  jobIds: z.array(z.string().min(1)).min(1).max(MAX_BULK_RERUN),
});

export const paginationQuerySchema = z.object({
  limit: z.coerce.number<number | string>().int().min(1).max(500).optional(),
  offset: z.coerce.number<number | string>().int().min(0).optional(),
});

export const getJobsSchema = paginationQuerySchema.extend({
  state: z.string().optional(),
  name: z.string().optional(),
  search: z.string().optional(),
  startDate: z.string().optional(),
  endDate: z.string().optional(),
});
export type GetJobsOptions = z.infer<typeof getJobsSchema>;

export const getLogsQuerySchema = z.object({
  afterId: z.coerce.number<number | string>().int().min(0).optional(),
  limit: z.coerce.number<number | string>().int().min(1).max(MAX_JOB_LOGS).optional(),
});

const state = z.custom<JobState>();
const number = z.custom<number>();
const date = z.custom<string>();
const dateOrNull = z.custom<string | null>();

const jobSchema = z.object({
  id: z.string(),
  name: z.string(),
  data: z.unknown(),
  state,
  priority: number,
  retryLimit: number,
  retryCount: number,
  retryDelay: number,
  runAt: date,
  startedAt: dateOrNull,
  completedAt: dateOrNull,
  createdAt: date,
  output: z.unknown(),
  error: z.string().nullable(),
  singletonKey: z.string().nullable(),
} satisfies Columns<JobRow>);
export type Job = z.infer<typeof jobSchema>;

const jobScheduleSchema = z.object({
  name: z.string(),
  cron: z.string(),
  data: z.unknown(),
  timezone: z.string().nullable(),
  lastRunAt: dateOrNull,
  createdAt: date,
  updatedAt: date,
} satisfies Columns<JobScheduleRow>);
export type JobSchedule = z.infer<typeof jobScheduleSchema>;

const jobLogSchema = z.object({
  id: z.number(),
  jobId: z.string(),
  jobName: z.string().nullable(),
  level: z.string(),
  message: z.string(),
  data: z.unknown(),
  timestamp: date,
} satisfies Columns<JobLogRow>);
export type JobLog = z.infer<typeof jobLogSchema>;

const jobStatsSchema = z.object({
  created: z.number(),
  active: z.number(),
  completed: z.number(),
  failed: z.number(),
  cancelled: z.number(),
} satisfies Record<JobState, z.ZodNumber>);
export type JobStats = z.infer<typeof jobStatsSchema>;

const bulkRerunResultSchema = z.object({
  jobId: z.string(),
  success: z.boolean(),
  newJobId: z.string().optional(),
  error: z.string().optional(),
});
export type BulkRerunResult = z.infer<typeof bulkRerunResultSchema>;

const done = json(z.object({ success: z.boolean() }));

export const jobsContract = defineContract("/jobs", {
  add: {
    route: "POST /",
    body: createJobSchema,
    returns: json(
      z.object({ jobId: z.string(), jobName: z.string(), data: z.unknown().optional() }),
      201,
    ),
  },
  bulkRerun: {
    route: "POST /bulk-rerun",
    body: bulkRerunSchema,
    returns: json(z.array(bulkRerunResultSchema)),
  },

  schedules: { route: "GET /schedule", returns: json(z.array(jobScheduleSchema)) },
  schedule: {
    route: "POST /schedule",
    body: scheduleJobSchema,
    returns: json(jobScheduleSchema, 201),
  },
  unschedule: { route: "DELETE /schedule/:jobName", returns: done },

  stats: { route: "GET /stats", returns: json(jobStatsSchema) },
  available: { route: "GET /available", returns: json(z.object({ jobs: z.array(z.string()) })) },
  purge: { route: "DELETE /state/:state", returns: json(z.object({ count: z.number() })) },
  list: {
    route: "GET /",
    query: getJobsSchema,
    returns: json(z.object({ jobs: z.array(jobSchema), total: z.number() })),
  },

  get: { route: "GET /:jobId", returns: json(jobSchema) },
  logs: {
    route: "GET /:jobId/logs",
    query: getLogsQuerySchema,
    returns: json(z.array(jobLogSchema)),
  },
  remove: { route: "DELETE /:jobId", returns: done },
  retry: { route: "POST /:jobId/retry", returns: done },
  cancel: { route: "POST /:jobId/cancel", returns: done },
  resume: { route: "POST /:jobId/resume", returns: done },
  rerun: { route: "POST /:jobId/rerun", returns: json(z.object({ newJobId: z.string() })) },
});
