import type { Jsonified } from "../../shared/json";
import type { Deleted } from "../../shared/api/common";
import { endpoint } from "../../shared/api/endpoint";
import type { RoutineRunStatus, RoutineTrigger } from "../../shared/machines/routine-run";

export type Schedule =
  | { kind: "once"; at: string }
  | { kind: "cron"; expr: string }
  | { kind: "interval"; minutes: number }
  | { kind: "manual" };

export type ClockSchedule = Exclude<Schedule, { kind: "manual" }>;

export interface RoutineCheck {
  url: string;
}

export type RoutineEnds = { afterRuns: number } | { until: string };

export type RoutineAction = "say" | "ask";

export interface RoutineTroubleData {
  status: "failed" | "needs_you";
  at: Date;
}

export interface RoutineData {
  id: string;
  botId: string;
  botName: string;
  name: string;
  prompt: string;
  action: RoutineAction;
  request: string | null;
  schedule: Schedule;
  scheduleDescription: string;
  tz: string | null;
  timeZone: string;
  enabled: boolean;
  nextRunAt: Date | null;
  done: boolean;
  blockedStreak: number;
  lastTrouble: RoutineTroubleData | null;
  pausedReason: string | null;
  hasHook: boolean;
  progress: string | null;
  check: RoutineCheck | null;
  lastCheckedAt: Date | null;
  tools: string[] | null;
  allowedTools: string[];
  model: string | null;
  ends: RoutineEnds | null;
  runCount: number;
  createdAt: Date;
  updatedAt: Date;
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
  startedAt: Date | null;
  finishedAt: Date | null;
  output: string | null;
  error: string | null;
  conversationId: string | null;
  tokens: number | null;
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
  action?: RoutineAction;
  schedule?: Schedule;
  tz?: string | null;
  check?: RoutineCheck | null;
  model?: string | null;
  ends?: RoutineEnds | null;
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
