import dayjs, { type Dayjs, type ManipulateType } from "dayjs";

type QuickPriority = "low" | "medium" | "high";

export interface QuickTask {
  title: string;
  due?: Date;
  priority?: QuickPriority;
}

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];
const PRIORITIES: Record<string, QuickPriority> = {
  "!high": "high",
  "!h": "high",
  "!medium": "medium",
  "!m": "medium",
  "!low": "low",
  "!l": "low",
  urgent: "high",
};
const PRIORITY_WORDS: Record<string, QuickPriority> = {
  high: "high",
  medium: "medium",
  low: "low",
};
const RELATIVE_UNITS: Record<string, { unit: ManipulateType; setsTime: boolean }> = {
  minute: { unit: "minute", setsTime: true },
  minutes: { unit: "minute", setsTime: true },
  min: { unit: "minute", setsTime: true },
  mins: { unit: "minute", setsTime: true },
  hour: { unit: "hour", setsTime: true },
  hours: { unit: "hour", setsTime: true },
  hr: { unit: "hour", setsTime: true },
  hrs: { unit: "hour", setsTime: true },
  day: { unit: "day", setsTime: false },
  days: { unit: "day", setsTime: false },
  week: { unit: "week", setsTime: false },
  weeks: { unit: "week", setsTime: false },
  wk: { unit: "week", setsTime: false },
  wks: { unit: "week", setsTime: false },
};

function stripTrailingPunct(word: string): string {
  return word.replace(/[,;:.!?]+$/, "");
}

function hasTrailingPunct(word: string): boolean {
  return /[,;:.!?]$/.test(word);
}

function matchWeekday(token: string): number {
  return WEEKDAYS.findIndex((name) => name === token || name.slice(0, 3) === token);
}

function matchMonth(token: string): number {
  return MONTHS.findIndex(
    (name) => name === token || (token.length === 3 && name.slice(0, 3) === token),
  );
}

function parseTime(token: string): [number, number] | undefined {
  const lower = token.toLowerCase();
  if (lower === "noon") return [12, 0];
  if (lower === "midnight") return [0, 0];
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i.exec(token);
  if (!m) return undefined;
  let hours = Number(m[1]);
  const minutes = m[2] ? Number(m[2]) : 0;
  const meridiem = m[3]?.toLowerCase();
  if (!meridiem && !m[2]) return undefined;
  if (minutes > 59) return undefined;
  if (meridiem) {
    if (hours < 1 || hours > 12) return undefined;
    if (meridiem === "pm" && hours !== 12) hours += 12;
    if (meridiem === "am" && hours === 12) hours = 0;
  } else if (hours > 23) {
    return undefined;
  }
  return [hours, minutes];
}

function matchBareTime(
  words: string[],
  index: number,
): { time: [number, number]; consumed: number } | undefined {
  const word = words[index];
  if (!word) return undefined;
  const next = words[index + 1];
  if (!hasTrailingPunct(word) && next) {
    const nextClean = stripTrailingPunct(next).toLowerCase();
    if (nextClean === "am" || nextClean === "pm") {
      const combined = parseTime(`${word}${nextClean}`);
      if (combined) return { time: combined, consumed: 2 };
    }
  }
  const single = parseTime(stripTrailingPunct(word));
  if (single) return { time: single, consumed: 1 };
  return undefined;
}

function matchTime(
  words: string[],
  index: number,
): { time: [number, number]; consumed: number } | undefined {
  const word = words[index];
  if (!word) return undefined;
  if (word.toLowerCase() === "at") {
    const afterAt = matchBareTime(words, index + 1);
    if (afterAt) return { time: afterAt.time, consumed: afterAt.consumed + 1 };
  }
  return matchBareTime(words, index);
}

function nextWeekdayDate(now: Dayjs, weekday: number): Dayjs {
  const ahead = (weekday - now.day() + 7) % 7 || 7;
  return now.add(ahead, "day").startOf("day");
}

function matchRelative(
  words: string[],
  index: number,
  now: Dayjs,
): { day: Dayjs; time?: [number, number]; consumed: number } | undefined {
  if (words[index]?.toLowerCase() !== "in") return undefined;
  const rawAmount = words[index + 1];
  const rawUnit = words[index + 2];
  if (!rawAmount || !rawUnit || !/^\d+$/.test(rawAmount)) return undefined;
  const amount = Number(rawAmount);
  if (amount <= 0) return undefined;
  const spec = RELATIVE_UNITS[stripTrailingPunct(rawUnit).toLowerCase()];
  if (!spec) return undefined;
  const target = now.add(amount, spec.unit);
  return {
    day: target.startOf("day"),
    ...(spec.setsTime ? { time: [target.hour(), target.minute()] } : {}),
    consumed: 3,
  };
}

function matchMonthDay(
  words: string[],
  index: number,
  now: Dayjs,
): { day: Dayjs; consumed: number } | undefined {
  const rawMonth = words[index];
  const rawDay = words[index + 1];
  if (!rawMonth || !rawDay || hasTrailingPunct(rawMonth)) return undefined;
  const monthIndex = matchMonth(rawMonth.toLowerCase());
  if (monthIndex === -1) return undefined;
  const dayMatch = /^(\d{1,2})(?:st|nd|rd|th)?$/i.exec(stripTrailingPunct(rawDay));
  if (!dayMatch) return undefined;
  const dayNum = Number(dayMatch[1]);
  const today = now.startOf("day");
  let candidate = now.startOf("year").month(monthIndex).date(dayNum);
  if (candidate.month() !== monthIndex || candidate.date() !== dayNum) return undefined;
  if (candidate.isBefore(today)) {
    candidate = now.add(1, "year").startOf("year").month(monthIndex).date(dayNum);
    if (candidate.month() !== monthIndex || candidate.date() !== dayNum) return undefined;
  }
  return { day: candidate, consumed: 2 };
}

function tidyTitle(
  kept: string[],
  consumedBeforeFirst: boolean,
  consumedAfterLast: boolean,
): string {
  let title = kept
    .join(" ")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,;])/g, "$1")
    .replace(/([,;])\s*[,;]+/g, "$1");
  if (consumedBeforeFirst) title = title.replace(/^[\s,;:\-–—]+/, "");
  if (consumedAfterLast) title = title.replace(/[\s,;:\-–—]+$/, "");
  return title.trim();
}

export function parseQuickTask(input: string, now = new Date()): QuickTask {
  const trimmed = input.trim();
  if (!trimmed) return { title: "" };
  const baseNow = dayjs(now);
  const words = trimmed.split(/\s+/);
  const kept: string[] = [];
  let priority: QuickPriority | undefined;
  let day: Dayjs | undefined;
  let time: [number, number] | undefined;
  let consumed = false;
  let firstKeptIndex = -1;
  let lastKeptIndex = -1;

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const clean = stripTrailingPunct(word);
    const lower = clean.toLowerCase();
    const next = words[i + 1];

    if (!priority && PRIORITIES[lower]) {
      priority = PRIORITIES[lower];
      consumed = true;
      continue;
    }
    if (
      !priority &&
      !hasTrailingPunct(word) &&
      PRIORITY_WORDS[lower] &&
      next &&
      stripTrailingPunct(next).toLowerCase() === "priority"
    ) {
      priority = PRIORITY_WORDS[lower];
      consumed = true;
      i += 1;
      continue;
    }
    if (!day && !time) {
      const relative = matchRelative(words, i, baseNow);
      if (relative) {
        day = relative.day;
        if (relative.time) time = relative.time;
        consumed = true;
        i += relative.consumed - 1;
        continue;
      }
    }
    if (!day && (lower === "today" || lower === "tonight")) {
      day = baseNow.startOf("day");
      if (lower === "tonight" && !time) time = [20, 0];
      consumed = true;
      continue;
    }
    if (!day && lower === "tomorrow") {
      day = baseNow.add(1, "day").startOf("day");
      consumed = true;
      continue;
    }
    if (!day && word.toLowerCase() === "next" && next) {
      const nextWeekday = matchWeekday(stripTrailingPunct(next).toLowerCase());
      if (nextWeekday !== -1) {
        day = nextWeekdayDate(baseNow, nextWeekday);
        consumed = true;
        i += 1;
        continue;
      }
    }
    if (!day) {
      const weekday = matchWeekday(lower);
      if (weekday !== -1) {
        day = nextWeekdayDate(baseNow, weekday);
        consumed = true;
        continue;
      }
      const monthDay = matchMonthDay(words, i, baseNow);
      if (monthDay) {
        day = monthDay.day;
        consumed = true;
        i += monthDay.consumed - 1;
        continue;
      }
    }
    if (!time) {
      const matchedTime = matchTime(words, i);
      if (matchedTime) {
        time = matchedTime.time;
        consumed = true;
        i += matchedTime.consumed - 1;
        continue;
      }
    }

    if (firstKeptIndex === -1) firstKeptIndex = i;
    lastKeptIndex = i;
    kept.push(word);
  }

  if (!consumed) return { title: trimmed };

  const title = tidyTitle(kept, firstKeptIndex > 0, lastKeptIndex < words.length - 1);
  if (!title) return { title: trimmed };
  if (!day && !time) return { title, ...(priority ? { priority } : {}) };

  const base = day ?? baseNow;
  const [hours, minutes] = time ?? [23, 59];
  let due = base.hour(hours).minute(minutes).second(0).millisecond(0);
  if (!day && !due.isAfter(baseNow)) {
    due = due.add(1, "day");
  }
  return { title, due: due.toDate(), ...(priority ? { priority } : {}) };
}
