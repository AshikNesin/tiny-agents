import dayjs from "dayjs";
import type { Routine, RoutineAction, Schedule } from "../../../routines/contract";
import { DEFAULT_TIME_ZONE, canonicalTimeZone, isTimeZone } from "../../../../shared/time-zone";
import {
  MAX_INTERVAL_MINUTES,
  MIN_CHECKED_INTERVAL_MINUTES,
  MIN_INTERVAL_MINUTES,
  atFromLocalInput,
  isValidCron,
  localInputFromAt,
} from "../../../routines/web/public";

export type ScheduleKind = "once" | "daily" | "weekly" | "interval" | "cron" | "manual";

const DEFAULT_TIME = "09:00";

export function browserTimeZone(): string {
  const zone = canonicalTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone ?? "");
  return zone && isTimeZone(zone) ? zone : DEFAULT_TIME_ZONE;
}

function defaultOnceInput(timeZone: string, now = new Date()): string {
  return localInputFromAt(dayjs(now).add(1, "day").toISOString(), timeZone).replace(
    /T\d{2}:\d{2}$/,
    `T${DEFAULT_TIME}`,
  );
}

export interface EditorForm {
  botId: string;
  name: string;
  prompt: string;
  action: RoutineAction;
  kind: ScheduleKind;
  onceAt: string;
  dailyTime: string;
  weeklyDays: string[];
  weeklyTime: string;
  intervalMinutes: string;
  cronExpr: string;
  checkUrl: string;
  tz: string;
  progress: string;
}

export function zoneOf(form: Pick<EditorForm, "tz">, fallback: string): string {
  const tz = form.tz.trim();
  return tz && isTimeZone(tz) ? tz : fallback;
}

export function formFromRoutine(routine: Routine): EditorForm {
  const schedule = routine.schedule;
  const zone = routine.timeZone;
  let kind: ScheduleKind = "cron";
  let onceAt = defaultOnceInput(zone);
  let dailyTime = DEFAULT_TIME;
  let weeklyDays = ["1"];
  let weeklyTime = DEFAULT_TIME;
  let intervalMinutes = "60";
  let cronExpr = "";
  if (schedule.kind === "once") {
    kind = "once";
    onceAt = localInputFromAt(schedule.at, zone) || defaultOnceInput(zone);
  } else if (schedule.kind === "manual") {
    kind = "manual";
  } else if (schedule.kind === "interval") {
    kind = "interval";
    intervalMinutes = String(schedule.minutes);
  } else if (schedule.kind === "cron") {
    kind = "cron";
    cronExpr = schedule.expr;
    const daily = schedule.expr.match(/^(\d+) (\d+) \* \* \*$/);
    if (daily) {
      kind = "daily";
      dailyTime = `${daily[2].padStart(2, "0")}:${daily[1].padStart(2, "0")}`;
    }
    const weekly = schedule.expr.match(/^(\d+) (\d+) \* \* ([0-7](?:[-,][0-7])*)$/);
    const days = weekly ? daysOf(weekly[3]) : null;
    if (weekly && days) {
      kind = "weekly";
      weeklyDays = days;
      weeklyTime = `${weekly[2].padStart(2, "0")}:${weekly[1].padStart(2, "0")}`;
    }
  }
  return {
    botId: routine.botId,
    name: routine.name,
    prompt: routine.prompt,
    action: routine.action,
    kind,
    onceAt,
    dailyTime,
    weeklyDays,
    weeklyTime,
    intervalMinutes,
    cronExpr,
    checkUrl: routine.check?.url ?? "",
    tz: routine.tz ?? "",
    progress: routine.progress ?? "",
  };
}

export function compileSchedule(
  form: EditorForm,
  timeZone: string,
): { schedule: Schedule; error?: undefined } | { schedule?: undefined; error: string } {
  switch (form.kind) {
    case "once": {
      if (!form.onceAt) return { error: "Pick a date and time" };
      const at = atFromLocalInput(form.onceAt.replace("T", " "), timeZone);
      if (new Date(at).getTime() <= Date.now()) return { error: "Pick a time in the future" };
      return { schedule: { kind: "once", at } };
    }
    case "daily": {
      const [hour, minute] = form.dailyTime.split(":").map(Number);
      return { schedule: { kind: "cron", expr: `${minute} ${hour} * * *` } };
    }
    case "weekly": {
      const [hour, minute] = form.weeklyTime.split(":").map(Number);
      if (form.weeklyDays.length === 0) return { error: "Pick at least one day" };
      const days = [...form.weeklyDays].sort((a, b) => Number(a) - Number(b)).join(",");
      return { schedule: { kind: "cron", expr: `${minute} ${hour} * * ${days}` } };
    }
    case "interval": {
      const minutes = Number(form.intervalMinutes);
      const floor = form.checkUrl.trim() ? MIN_CHECKED_INTERVAL_MINUTES : MIN_INTERVAL_MINUTES;
      if (!Number.isInteger(minutes) || minutes < floor || minutes > MAX_INTERVAL_MINUTES) {
        return {
          error:
            `Interval must be ${floor} to ${MAX_INTERVAL_MINUTES} minutes` +
            (floor === MIN_INTERVAL_MINUTES ? "; add a check URL to run more often" : ""),
        };
      }
      return { schedule: { kind: "interval", minutes } };
    }
    case "cron": {
      const expr = form.cronExpr.trim();
      if (!expr) return { error: "Cron expression is required" };
      if (!isValidCron(expr)) {
        return {
          error: "Use a 5-field cron expression (minute hour day-of-month month day-of-week)",
        };
      }
      return { schedule: { kind: "cron", expr } };
    }
    case "manual":
      return { schedule: { kind: "manual" } };
  }
}

export function defaultForm(timeZone: string = browserTimeZone()): EditorForm {
  return {
    botId: "",
    name: "",
    prompt: "",
    action: "ask",
    kind: "daily",
    onceAt: defaultOnceInput(timeZone),
    dailyTime: DEFAULT_TIME,
    weeklyDays: ["1"],
    weeklyTime: DEFAULT_TIME,
    intervalMinutes: "60",
    cronExpr: "",
    checkUrl: "",
    tz: timeZone,
    progress: "",
  };
}

function daysOf(field: string): string[] | null {
  const days = new Set<string>();
  for (const part of field.split(",")) {
    const [from, to = from] = part.split("-").map(Number);
    if (from === undefined || to < from) return null;
    for (let day = from; day <= to; day++) days.add(String(day % 7));
  }
  return [...days];
}

export function nameFromPrompt(prompt: string): string {
  const line = (prompt.trim().split("\n")[0] ?? "").replace(/[.!?:;,]+$/, "");
  if (line.length <= 40) return line;
  const cut = line.slice(0, 40);
  const space = cut.lastIndexOf(" ");
  return (space > 20 ? cut.slice(0, space) : cut).replace(/[\s.,;:–-]+$/, "");
}
