import type { ZodType } from "zod";
import type { Logger } from "@groot/core/logger";
import type { AddJobOptions } from "./wire-types";

export type { Job, NewJob, JobSchedule, JobLog } from "./schema";
export type { JobAction, JobState } from "../lifecycle";
export type { BulkRerunResult, GetJobsOptions, JobStats, ScheduleJobOptions } from "./wire-types";

export interface JobContext<T = unknown> {
  id: string;
  name: string;
  data: T;
  attempt: number;
  logger: Logger;
}

export type JobHandler<T = unknown, R = unknown> = (job: JobContext<T>) => Promise<R> | R;

export type JobPayloadSchema = ZodType & { _zod: { input: object; output: object } };

export interface RegisteredJob {
  readonly name: string;
  readonly schema?: JobPayloadSchema;
  readonly handler: JobHandler<never>;
}

export interface SendJobOptions extends AddJobOptions {
  runAt?: Date;
}

export interface JobQueryResponse {
  jobs: import("./schema").Job[];
  total: number;
}

export interface TickOptions {
  limit?: number;
  schedules?: boolean;
  housekeeping?: boolean;
}

export interface TickResult {
  scheduled: number;
  claimed: number;
  completed: number;
  retried: number;
  failed: number;
}
