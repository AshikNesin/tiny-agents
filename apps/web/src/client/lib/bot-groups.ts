import dayjs from "dayjs";
import type { BotListEntry } from "../../shared/api/bots";

export const RECENT_FOLD_LIMIT = 5;

export interface BotGroups {
  needsYou: BotListEntry[];
  working: BotListEntry[];
  pinned: BotListEntry[];
  recent: BotListEntry[];
}

const newestFirst = (a: BotListEntry, b: BotListEntry) =>
  b.lastActivityAt.localeCompare(a.lastActivityAt);

export function groupBots(bots: BotListEntry[]): BotGroups {
  const needsYou = bots.filter((bot) => bot.approvals + bot.questions > 0).sort(newestFirst);
  const working = bots.filter((bot) => bot.replying && !needsYou.includes(bot)).sort(newestFirst);
  const pinned = bots
    .filter((bot) => bot.pinnedAt !== null)
    .sort((a, b) => (a.pinnedAt ?? "").localeCompare(b.pinnedAt ?? ""));
  const recent = bots.filter((bot) => bot.pinnedAt === null).sort(newestFirst);
  return { needsYou, working, pinned, recent };
}

export function visibleRecent(
  recent: BotListEntry[],
  expanded: boolean,
  activeId: string | null,
  limit = RECENT_FOLD_LIMIT,
): BotListEntry[] {
  if (expanded || recent.length <= limit) return recent;
  const head = recent.slice(0, limit);
  const active = activeId ? recent.find((bot) => bot.id === activeId) : undefined;
  return active && !head.includes(active) ? [...head, active] : head;
}

export function relativeTime(iso: string, now = Date.now()): string {
  const date = dayjs(iso);
  if (!date.isValid()) return "";
  const current = dayjs(now);
  const minutes = current.diff(date, "minute");
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  if (date.isSame(current, "day")) return `${Math.floor(minutes / 60)}h`;
  if (date.isSame(current.subtract(1, "day"), "day")) return "Yesterday";
  if (current.diff(date, "day") < 6)
    return date.toDate().toLocaleDateString(undefined, { weekday: "short" });
  return date.toDate().toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

export function previewLine(text: string): string {
  return text
    .replace(/[*`#>]+/g, "")
    .replace(/(?<![\p{L}\p{N}_])(_{1,2})(?=[^\s_])(.+?)(?<=[^\s_])\1(?![\p{L}\p{N}_])/gu, "$2")
    .replace(/\s+/g, " ")
    .trim();
}
