export type CheckinOutcome =
  | "unchanged"
  | "nothing"
  | "suggested"
  | "repeat"
  | "over_budget"
  | "held"
  | "no_model"
  | "backed_off";

const CHECKIN_HOURS = [8, 11, 14, 17, 20] as const;
export const SUGGESTIONS_PER_DAY = 3;
export const FOLLOW_UP_AFTER_MS = 20 * 60 * 60 * 1000;
export const FOLLOW_UPS_PER_CHECKIN = 2;
export const QUIET_AFTER = 3;
export const HELD_MAX = 6;
export const DISMISS_REASONS = ["Not relevant", "Already done", "Not now"] as const;
export type DismissReason = (typeof DISMISS_REASONS)[number];
const NOT_NOW_MS = 7 * 24 * 60 * 60 * 1000;

export function offerAgain(reason: string | null, dismissedAt: Date | null, now: Date): boolean {
  return (
    reason === "Not now" &&
    dismissedAt !== null &&
    now.getTime() - dismissedAt.getTime() >= NOT_NOW_MS
  );
}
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
export const NOTHING_NEW = "NOTHING NEW";
export const NEXT_LOOK = "its next look";

export type SelfStartKind = "suggestion" | "follow_up" | "look";

export function isNothingNew(reply: string): boolean {
  return /^\W*nothing new\W*$/i.test(reply.trim());
}

function localClock(now: Date, timeZone: string): { hour: number; intoHourMs: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    hour: part("hour"),
    intoHourMs: (part("minute") * 60 + part("second")) * 1000 + now.getMilliseconds(),
  };
}

export function latestSlot(now: Date, timeZone: string): Date | null {
  const { hour, intoHourMs } = localClock(now, timeZone);
  const slot = CHECKIN_HOURS.findLast((start) => start <= hour);
  if (slot === undefined) return null;
  return new Date(now.getTime() - (hour - slot) * 3_600_000 - intoHourMs);
}

export function checkinDue(now: Date, last: Date | null, timeZone: string): boolean {
  const slot = latestSlot(now, timeZone);
  if (!slot) return false;
  return last === null || last.getTime() < slot.getTime();
}

export function startOfLocalDay(now: Date, timeZone: string): Date {
  const { hour, intoHourMs } = localClock(now, timeZone);
  return new Date(now.getTime() - hour * 3_600_000 - intoHourMs);
}

export type Verdict =
  | { kind: "nothing" }
  | { kind: "suggest"; title: string; why: string; rank: number };

const RANKS: Record<string, number> = { low: 0, normal: 1, high: 2 };

const TITLE_CHARS = 120;
const WHY_CHARS = 300;

export function parseVerdict(reply: string): Verdict {
  const lines = reply
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const title = /^SUGGEST:\s*(.+)$/i.exec(lines[0] ?? "")?.[1]?.trim();
  if (!title) return { kind: "nothing" };
  const why = /^WHY:\s*(.+)$/i.exec(lines[1] ?? "")?.[1]?.trim() ?? "";
  const urgency = /^URGENCY:\s*(\w+)/i.exec(lines[2] ?? "")?.[1]?.toLowerCase() ?? "normal";
  return {
    kind: "suggest",
    title: title.slice(0, TITLE_CHARS),
    why: why.slice(0, WHY_CHARS),
    rank: RANKS[urgency] ?? 1,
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
