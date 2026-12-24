import type { JobSchedule } from "../server/wire-types";

export type JobName = string;

export type { JobAction, JobState } from "../lifecycle";
export type {
  AddJobOptions,
  BulkRerunResult,
  Job,
  JobLog,
  JobSchedule,
  JobStats,
  ScheduleJobOptions,
} from "../server/wire-types";

export type ScheduledJob = JobSchedule;
