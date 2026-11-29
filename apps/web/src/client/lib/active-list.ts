import type { BotListEntry } from "../../shared/api/bots";
import { groupBots } from "./bot-groups";
import { activeThreads, groupOf } from "./code/list";
import type { ThreadSummary } from "./code/api";

type ActiveItem =
  | { kind: "bot"; id: string; at: string; bot: BotListEntry }
  | { kind: "thread"; id: string; at: string; thread: ThreadSummary };

interface ActiveGroup {
  key: "needs-you" | "working";
  label: string;
  items: ActiveItem[];
}

export const ACTIVE_FOLD_LIMIT = 8;

const botItem = (bot: BotListEntry): ActiveItem => ({
  kind: "bot",
  id: bot.id,
  at: bot.lastActivityAt,
  bot,
});

const newestFirst = (items: ActiveItem[]) =>
  items.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

export function activeGroups(
  bots: BotListEntry[],
  threads: readonly ThreadSummary[],
  limit = ACTIVE_FOLD_LIMIT,
): { groups: ActiveGroup[]; more: number } {
  const { needsYou, working } = groupBots(bots);
  const threadItems = (key: ActiveGroup["key"]) =>
    activeThreads(threads)
      .filter((thread) => groupOf(thread) === key)
      .map((thread): ActiveItem => ({
        kind: "thread",
        id: thread.id,
        at: thread.updatedAt,
        thread,
      }));
  const all: ActiveGroup[] = [
    {
      key: "needs-you",
      label: "Needs you",
      items: newestFirst([...needsYou.map(botItem), ...threadItems("needs-you")]),
    },
    {
      key: "working",
      label: "Working",
      items: newestFirst([...working.map(botItem), ...threadItems("working")]),
    },
  ];
  let room = limit;
  const groups = all
    .map((group) => {
      const items = group.items.slice(0, room);
      room -= items.length;
      return { ...group, items };
    })
    .filter((group) => group.items.length > 0);
  const total = all.reduce((sum, group) => sum + group.items.length, 0);
  return { groups, more: total - (limit - room) };
}
