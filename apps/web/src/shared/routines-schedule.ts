import { Cron } from "croner";
import cronstrue from "cronstrue";
import type { ClockSchedule, Schedule } from "./api/routines";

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
      return new Date(from.getTime() + schedule.minutes * 60_000);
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

function partsIn(date: Date, timeZone: string): Record<string, number> {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const out: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== "literal") out[part.type] = Number(part.value);
  }
  return out;
}

function offsetMs(date: Date, timeZone: string): number {
  const p = partsIn(date, timeZone);
  const asUtc = Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

function wallTimeToInstant(
  wall: { year: number; month: number; day: number; hour: number; minute: number },
  timeZone: string,
): Date {
  const guess = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute);
  const first = guess - offsetMs(new Date(guess), timeZone);
  const second = guess - offsetMs(new Date(first), timeZone);
  return new Date(second);
}

const LOCAL_INPUT = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/;
const CLOCK_ONLY = /^(\d{1,2}):(\d{2})$/;

export function atFromLocalInput(value: string, timeZone: string, now = new Date()): string {
  const full = LOCAL_INPUT.exec(value.trim());
  if (full) {
    const [, year, month, day, hour, minute] = full.map(Number);
    return wallTimeToInstant(
      { year: year!, month: month!, day: day!, hour: hour!, minute: minute! },
      timeZone,
    ).toISOString();
  }
  const clock = CLOCK_ONLY.exec(value.trim());
  if (clock) {
    const hour = Number(clock[1]);
    const minute = Number(clock[2]);
    const today = partsIn(now, timeZone);
    let at = wallTimeToInstant(
      { year: today.year!, month: today.month!, day: today.day!, hour, minute },
      timeZone,
    );
    if (at.getTime() <= now.getTime()) {
      const tomorrow = partsIn(new Date(at.getTime() + 24 * 60 * 60_000), timeZone);
      at = wallTimeToInstant(
        { year: tomorrow.year!, month: tomorrow.month!, day: tomorrow.day!, hour, minute },
        timeZone,
      );
    }
    return at.toISOString();
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime()) || !/[zZ]|[+-]\d{2}:?\d{2}$/.test(value.trim())) {
    throw new Error(
      `"${value}" is not a time. Use HH:MM, YYYY-MM-DD HH:MM, or an ISO time with an offset.`,
    );
  }
  return parsed.toISOString();
}

export function localInputFromAt(at: string, timeZone: string): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "";
  const p = partsIn(date, timeZone);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${two(p.month!)}-${two(p.day!)}T${two(p.hour!)}:${two(p.minute!)}`;
}

export const SCHEDULED_PATH = "/tasks?tab=scheduled";
