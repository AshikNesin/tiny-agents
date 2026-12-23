import { Cron } from "croner";
import cronstrue from "cronstrue";
import dayjs from "dayjs";
import timezone from "dayjs/plugin/timezone.js";
import utc from "dayjs/plugin/utc.js";
import type { ClockSchedule, Schedule } from "../core-plugins/routines/contract";

dayjs.extend(utc);
dayjs.extend(timezone);

export const DEFAULT_TIME_ZONE = "Asia/Kolkata";

export const MIN_CHECKED_INTERVAL_MINUTES = 5;
export const MIN_INTERVAL_MINUTES = 60;
export const MAX_INTERVAL_MINUTES = 1440;
export const MAX_NAME_CHARS = 80;
export const MAX_PROMPT_CHARS = 20_000;
export const MAX_PROGRESS_CHARS = 1_500;

const formats = new Map<string, Intl.DateTimeFormat>();

function cached(key: string, make: () => Intl.DateTimeFormat): Intl.DateTimeFormat {
  let format = formats.get(key);
  if (!format) {
    format = make();
    formats.set(key, format);
  }
  return format;
}

const ZONE_LOCALES = ["en-GB", "en-US", "en-IN"] as const;
const NUMERIC_ZONE = /^(GMT|UTC)[+-]/;

function zoneName(date: Date, timeZone: string): string {
  let fallback = "";
  for (const locale of ZONE_LOCALES) {
    const name =
      cached(
        `zone:${locale}:${timeZone}`,
        () => new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: "short" }),
      )
        .formatToParts(date)
        .find((part) => part.type === "timeZoneName")?.value ?? "";
    if (name && !NUMERIC_ZONE.test(name)) return name;
    fallback ||= name;
  }
  return fallback;
}

export function formatIn(value: Date | string | number, timeZone: string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const stamp = cached(
    `stamp:${timeZone}`,
    () =>
      new Intl.DateTimeFormat("en-GB", {
        timeZone,
        weekday: "short",
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }),
  ).format(date);
  return `${stamp} ${zoneName(date, timeZone)}`;
}

export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function cronOf(expr: string, timeZone: string): Cron {
  return new Cron(expr, { timezone: timeZone, paused: true });
}

export function isValidCron(expr: string): boolean {
  if (expr.trim().split(/\s+/).length !== 5) return false;
  try {
    return cronOf(expr, DEFAULT_TIME_ZONE).nextRun() !== null;
  } catch {
    return false;
  }
}

export function describeSchedule(schedule: Schedule, timeZone: string): string {
  switch (schedule.kind) {
    case "once":
      return `Once, ${formatIn(schedule.at, timeZone)}`;
    case "cron":
      return `${cronstrue.toString(schedule.expr, { use24HourTimeFormat: true })} (${timeZone})`;
    case "interval": {
      const minutes = schedule.minutes;
      if (minutes % 60 === 0) {
        const hours = minutes / 60;
        return hours === 1 ? "Every hour" : `Every ${hours} hours`;
      }
      return `Every ${minutes} minutes`;
    }
    case "manual":
      return "Only when run by hand or by its webhook";
  }
}

const ZONE_ALIASES: Record<string, string> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Europe/Kiev": "Europe/Kyiv",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "Pacific/Truk": "Pacific/Chuuk",
};

export function canonicalTimeZone(zone: string): string {
  return ZONE_ALIASES[zone] ?? zone;
}

export function friendlySchedule(schedule: Schedule, timeZone: string, now = new Date()): string {
  if (schedule.kind !== "cron") return describeSchedule(schedule, timeZone);
  const zone = zoneName(now, timeZone);
  const daily = schedule.expr.match(/^(\d+) (\d+) \* \* \*$/);
  if (daily) {
    const time = `${daily[2]!.padStart(2, "0")}:${daily[1]!.padStart(2, "0")}`;
    return `Every day at ${time} ${zone}`;
  }
  return `${cronstrue.toString(schedule.expr, { use24HourTimeFormat: true })} ${zone}`;
}

export function isClockSchedule(schedule: Schedule): schedule is ClockSchedule {
  return schedule.kind !== "manual";
}

export function nextOccurrence(schedule: ClockSchedule, from: Date, timeZone: string): Date {
  switch (schedule.kind) {
    case "once":
      return new Date(schedule.at);
    case "cron": {
      const next = cronOf(schedule.expr, timeZone).nextRun(from);
      if (!next) throw new Error(`The cron expression "${schedule.expr}" never fires again`);
      return next;
    }
    case "interval":
      return dayjs(from).add(schedule.minutes, "minute").toDate();
  }
}

export function previewFireTimes(
  schedule: Schedule,
  from: Date,
  timeZone: string,
  count = 3,
): Date[] {
  if (!isClockSchedule(schedule)) return [];
  if (schedule.kind === "once") return [new Date(schedule.at)];
  const times: Date[] = [];
  let cursor = from;
  for (let i = 0; i < count; i++) {
    cursor = nextOccurrence(schedule, cursor, timeZone);
    times.push(cursor);
  }
  return times;
}

const LOCAL_INPUT = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}$/;
const CLOCK_ONLY = /^(\d{1,2}):(\d{2})$/;

export function atFromLocalInput(value: string, timeZone: string, now = new Date()): string {
  const trimmed = value.trim();
  if (LOCAL_INPUT.test(trimmed)) {
    return dayjs.tz(trimmed.replace("T", " "), timeZone).toISOString();
  }
  const clock = CLOCK_ONLY.exec(trimmed);
  if (clock) {
    const hour = Number(clock[1]);
    const minute = Number(clock[2]);
    let at = dayjs(now).tz(timeZone).hour(hour).minute(minute).second(0).millisecond(0);
    if (!at.isAfter(now)) {
      at = at.add(1, "day");
    }
    return at.toISOString();
  }
  const parsed = dayjs(trimmed);
  if (!parsed.isValid() || !/[zZ]|[+-]\d{2}:?\d{2}$/.test(trimmed)) {
    throw new Error(
      `"${value}" is not a time. Use HH:MM, YYYY-MM-DD HH:MM, or an ISO time with an offset.`,
    );
  }
  return parsed.toISOString();
}

export function localInputFromAt(at: string, timeZone: string): string {
  const date = dayjs(at);
  if (!date.isValid()) return "";
  return date.tz(timeZone).format("YYYY-MM-DDTHH:mm");
}

export const SCHEDULED_PATH = "/tasks?tab=scheduled";
