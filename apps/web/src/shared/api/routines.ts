import type { Jsonified } from "../json";
import type { Deleted } from "./common";
import { endpoint } from "./endpoint";
import type { RoutineRunStatus } from "../machines/routine-run";

export type Schedule =
  | { kind: "once"; at: string }
  | { kind: "cron"; expr: string }
  | { kind: "interval"; minutes: number }
  | { kind: "webhook" };

export type ClockSchedule = Exclude<Schedule, { kind: "webhook" }>;

export type RoutineTrigger = "schedule" | "manual" | "webhook";

export interface RoutineData {
  id: string;
  botId: string;
  botName: string;
  name: string;
  prompt: string;
  schedule: Schedule;
  scheduleDescription: string;
  enabled: boolean;
  nextRunAt: Date | null;
  done: boolean;
  blockedStreak: number;
  pausedReason: string | null;
  hasHook: boolean;
  progress: string | null;
  messageRate: MessageRate | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface MessageRate {
  runs: number;
  messaged: number;
}

export type Routine = Jsonified<RoutineData>;

type RoutineWithPreviewData = RoutineData & { nextFireTimes: string[] };
export type RoutineWithPreview = Jsonified<RoutineWithPreviewData>;

export interface RoutineRunData {
  id: string;
  routineId: string;
  scheduledFor: Date;
  status: RoutineRunStatus;
  trigger: RoutineTrigger;
  requestId: string;
  submittedAt: Date | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  output: string | null;
  error: string | null;
  conversationId: string | null;
  tokens: number | null;
  messages: number | null;
}

export type RecentRoutineRunData = RoutineRunData & { routineName: string; botName: string };

export type RoutineRun = Jsonified<RoutineRunData> & { routineName?: string; botName?: string };

export interface RoutineRuns {
  runs: RoutineRun[];
}

export interface RoutineHook {
  url: string;
  secret: string | null;
}

export interface RoutineHookBody {
  signed: boolean;
}

export interface RoutineHookAccepted {
  duplicate: boolean;
}

export interface RoutineRunStarted {
  runId: string;
}

export interface RoutineUpdateBody {
  botId?: string;
  name?: string;
  prompt?: string;
  schedule?: Schedule;
  enabled?: boolean;
  progress?: string | null;
}

export type RoutineCreateBody = RoutineUpdateBody & {
  botId: string;
  name: string;
  prompt: string;
  schedule: Schedule;
};

export interface RoutineRunsQuery {
  limit?: number;
}

export const routineEndpoints = {
  list: endpoint<Routine[]>()("get", "/routines"),
  create: endpoint<RoutineWithPreview, RoutineCreateBody>()("post", "/routines"),
  recentRuns: endpoint<RoutineRuns, undefined, RoutineRunsQuery>()("get", "/routines/runs/recent"),
  get: endpoint<Routine>()("get", "/routines/:id"),
  update: endpoint<RoutineWithPreview, RoutineUpdateBody>()("patch", "/routines/:id"),
  remove: endpoint<Deleted>()("delete", "/routines/:id"),
  pause: endpoint<Routine>()("post", "/routines/:id/pause"),
  resume: endpoint<Routine>()("post", "/routines/:id/resume"),
  runNow: endpoint<RoutineRunStarted>()("post", "/routines/:id/run"),
  rotateHook: endpoint<RoutineHook, RoutineHookBody>()("post", "/routines/:id/hook"),
  listRuns: endpoint<RoutineRuns, undefined, RoutineRunsQuery>()("get", "/routines/:id/runs"),
};

export const routineHook = endpoint<RoutineHookAccepted>()("post", "/routines/hooks/:token");
