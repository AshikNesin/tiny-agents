import { z } from "zod";
import { appEnv, type AppEnv } from "../../env";
import { option } from "../options/options";
import {
  DEFAULT_TIME_ZONE,
  MAX_INTERVAL_MINUTES,
  MAX_NAME_CHARS,
  MAX_PROGRESS_CHARS,
  MAX_PROMPT_CHARS,
  MIN_CHECKED_INTERVAL_MINUTES,
  MIN_INTERVAL_MINUTES,
  describeSchedule,
  formatIn,
  isClockSchedule,
  isTimeZone,
  isValidCron,
  nextOccurrence,
} from "../../../shared/routines-schedule";
import type { RoutineEnds, Schedule } from "../../../shared/api/routines";

export {
  MAX_NAME_CHARS,
  MAX_PROGRESS_CHARS,
  MAX_PROMPT_CHARS,
  describeSchedule,
  formatIn,
  isClockSchedule,
  nextOccurrence,
};
export type { Schedule };

export const MAX_ROUTINES = 50;

const cronExpr = z
  .string()
  .trim()
  .min(1, "Cron expression is required")
  .refine((value) => value.split(/\s+/).length === 5, {
    message: "Use a 5-field cron expression (minute hour day-of-month month day-of-week)",
  })
  .refine(isValidCron, { message: "Not a valid cron expression" });

const onceSchema = z.object({
  kind: z.literal("once"),
  at: z.string().refine((value) => z.iso.datetime({ offset: true }).safeParse(value).success, {
    message: "Provide an ISO datetime with an explicit offset (e.g. 2026-11-01T09:00:00+05:30)",
  }),
});

const intervalSchema = z.object({
  kind: z.literal("interval"),
  minutes: z
    .number()
    .int()
    .min(
      MIN_CHECKED_INTERVAL_MINUTES,
      `Interval must be at least ${MIN_CHECKED_INTERVAL_MINUTES} minutes`,
    )
    .max(MAX_INTERVAL_MINUTES, `Interval must be at most ${MAX_INTERVAL_MINUTES} minutes (24h)`),
});

const cronSchema = z.object({ kind: z.literal("cron"), expr: cronExpr });

const manualSchema = z.strictObject({ kind: z.literal("manual") });

const webhookAlias = z
  .strictObject({ kind: z.literal("webhook") })
  .transform(() => ({ kind: "manual" as const }));

export const scheduleSchema = z.union([
  z.discriminatedUnion("kind", [onceSchema, cronSchema, intervalSchema, manualSchema]),
  webhookAlias,
]);

export const checkSchema = z.strictObject({
  url: z.url({ protocol: /^https?$/, message: "The check must be an http or https URL" }),
});

export const endsSchema = z.union([
  z.strictObject({ afterRuns: z.number().int().min(1).max(10_000) }),
  z.strictObject({
    until: z.string().refine((value) => z.iso.datetime({ offset: true }).safeParse(value).success, {
      message: "Provide an ISO datetime with an explicit offset",
    }),
  }),
]);

export const tzSchema = z
  .string()
  .trim()
  .refine(isTimeZone, { message: "Not a time zone, e.g. Asia/Kolkata" });

export function parseSchedule(value: unknown): Schedule {
  return scheduleSchema.parse(value);
}

export function safeParseSchedule(value: unknown): Schedule | undefined {
  const result = scheduleSchema.safeParse(value);
  return result.success ? result.data : undefined;
}

export function safeParseEnds(value: unknown): RoutineEnds | undefined {
  const result = endsSchema.safeParse(value);
  return result.success ? result.data : undefined;
}

export function ownerTimeZone(env: AppEnv = appEnv()): string {
  const chosen = option("timeZone", env) ?? env.TZ;
  return chosen && isTimeZone(chosen) ? chosen : DEFAULT_TIME_ZONE;
}

export function timeZoneOf(routine: { tz: string | null }): string {
  return routine.tz && isTimeZone(routine.tz) ? routine.tz : ownerTimeZone();
}

export function periodMinutes(schedule: Schedule, timeZone: string): number | undefined {
  if (schedule.kind === "interval") return schedule.minutes;
  if (schedule.kind !== "cron") return undefined;
  try {
    const a = nextOccurrence(schedule, new Date(0), timeZone);
    const b = nextOccurrence(schedule, a, timeZone);
    const minutes = Math.round((b.getTime() - a.getTime()) / 60_000);
    return minutes > 0 ? minutes : undefined;
  } catch {
    return undefined;
  }
}

export function frequencyProblem(
  schedule: Schedule,
  timeZone: string,
  checked: boolean,
): string | undefined {
  const period = periodMinutes(schedule, timeZone);
  if (period === undefined) return undefined;
  const floor = checked ? MIN_CHECKED_INTERVAL_MINUTES : MIN_INTERVAL_MINUTES;
  if (period >= floor) return undefined;
  return checked
    ? `A routine can run at most every ${MIN_CHECKED_INTERVAL_MINUTES} minutes.`
    : `Without a check, a routine can run at most once an hour. Add a check URL so the server ` +
        `skips the model when nothing changed, or run it less often.`;
}

export function isSpentOnce(schedule: Schedule, now: Date): boolean {
  return schedule.kind === "once" && new Date(schedule.at).getTime() <= now.getTime();
}

export function formatLateness(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) {
    const rest = minutes % 60;
    return rest ? `${Math.floor(minutes / 60)}h ${rest}m` : `${minutes / 60}h`;
  }
  const days = Math.floor(minutes / (24 * 60));
  return days === 1 ? "1 day" : `${days} days`;
}

export function graceMinutes(periodMin: number): number {
  return Math.min(120, Math.max(5, Math.round(periodMin / 2)));
}

export function withinGrace(
  schedule: Schedule,
  timeZone: string,
  scheduledFor: Date,
  now: Date,
): boolean {
  if (schedule.kind === "once") return true;
  const period = periodMinutes(schedule, timeZone);
  if (period === undefined) return true;
  return now.getTime() - scheduledFor.getTime() <= graceMinutes(period) * 60_000;
}

export function endsReached(
  ends: RoutineEnds | undefined,
  runCount: number,
  next: Date | null,
): boolean {
  if (!ends) return false;
  if ("afterRuns" in ends) return runCount >= ends.afterRuns;
  return next !== null && next.getTime() > new Date(ends.until).getTime();
}

export function nextAfter(schedule: Schedule, timeZone: string, from: Date): Date | null {
  if (!isClockSchedule(schedule) || schedule.kind === "once") return null;
  return nextOccurrence(schedule, from, timeZone);
}
