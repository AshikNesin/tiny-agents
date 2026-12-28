import dayjs from "dayjs";
import timezone from "dayjs/plugin/timezone.js";
import utc from "dayjs/plugin/utc.js";

dayjs.extend(utc);
dayjs.extend(timezone);

export type CheckinOutcome =
  | "nothing_new"
  | "unsettled"
  | "nothing"
  | "suggested"
  | "repeat"
  | "ungrounded"
  | "over_budget"
  | "no_model";

const CHECKIN_HOURS = [8, 11, 14, 17, 20] as const;
export const SUGGESTIONS_PER_DAY = 3;
export const FOLLOW_UP_AFTER_MS = 20 * 60 * 60 * 1000;
export const FOLLOW_UPS_PER_CHECKIN = 2;
export const SETTLED_AFTER_MS = 30 * 60 * 1000;
const EXCHANGE_LINES = 24;
export const DISMISS_REASONS = ["Not relevant", "Already done", "Not now"] as const;
export type DismissReason = (typeof DISMISS_REASONS)[number];
export const HANDLED_REASON: DismissReason = "Already done";
export const SNOOZE_REASON: DismissReason = "Not now";
export const EXPIRED_REASON = "Expired";
export const SNOOZED_FOR_MS = 7 * 24 * 60 * 60 * 1000;
export const SUGGESTION_KEPT_MS = 7 * 24 * 60 * 60 * 1000;
const SELF_STARTS_PER_DAY = 20;
const SELF_STARTS_MAX = 500;

export function selfStartsProblem(value: string): string | undefined {
  return /^\d+$/.test(value) && Number(value) <= SELF_STARTS_MAX
    ? undefined
    : `Give a whole number from 0 to ${SELF_STARTS_MAX}. 0 stops bots starting anything on their own.`;
}

export function selfStartLimit(setting: string | undefined): number {
  return setting !== undefined && selfStartsProblem(setting) === undefined
    ? Number(setting)
    : SELF_STARTS_PER_DAY;
}
export const NOTHING_NEW = "NOTHING_NEW";

export function isNothingNew(reply: string): boolean {
  return /^\W*nothing[\s_]+new\W*$/i.test(reply.trim());
}
export const NEXT_LOOK = "its next look";

export type SelfStartKind = "suggestion" | "follow_up" | "look";

export function latestSlot(now: Date, timeZone: string): Date | null {
  const local = dayjs(now).tz(timeZone);
  const slot = CHECKIN_HOURS.findLast((start) => start <= local.hour());
  if (slot === undefined) return null;
  return local.hour(slot).minute(0).second(0).millisecond(0).toDate();
}

export function checkinDue(now: Date, last: Date | null, timeZone: string): boolean {
  const slot = latestSlot(now, timeZone);
  if (!slot) return false;
  return last === null || last.getTime() < slot.getTime();
}

export function startOfLocalDay(now: Date, timeZone: string): Date {
  return dayjs(now).tz(timeZone).startOf("day").toDate();
}

export function endOfLocalDay(now: Date, timeZone: string): Date {
  return dayjs(now).tz(timeZone).endOf("day").toDate();
}

export interface ExchangeLine {
  id: string;
  who: "owner" | "bot";
  text: string;
  at: number;
}

export interface Exchange {
  lines: ExchangeLine[];
  through: number;
}

export function exchangeAfter(lines: readonly ExchangeLine[], seenAt: number): Exchange {
  const fresh = lines.filter((line) => line.at > seenAt);
  return {
    lines: fresh.slice(-EXCHANGE_LINES),
    through: fresh.at(-1)?.at ?? seenAt,
  };
}

export interface Verdict {
  handled: number[];
  suggest: { title: string; why: string; from: number } | null;
}

const TITLE_CHARS = 120;
const WHY_CHARS = 300;

export function parseVerdict(reply: string): Verdict {
  const lines = reply.split("\n").map((line) => line.trim());
  const field = (name: string) =>
    lines
      .map((line) => new RegExp(`^${name}:\\s*(.+)$`, "i").exec(line)?.[1]?.trim())
      .find((value) => value !== undefined);
  const handled = [...(field("HANDLED") ?? "").matchAll(/\d+/g)].map((match) => Number(match[0]));
  const title = field("SUGGEST");
  const from = Number(/\d+/.exec(field("FROM") ?? "")?.[0]);
  if (!title || !Number.isInteger(from)) return { handled, suggest: null };
  return {
    handled,
    suggest: {
      title: title.slice(0, TITLE_CHARS),
      why: (field("WHY") ?? "").slice(0, WHY_CHARS),
      from,
    },
  };
}

export function sameTitle(a: string, b: string): boolean {
  const plain = (text: string) =>
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  return plain(a) === plain(b);
}
