import { oneLine } from "@tiny-agents/std";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MessageSquareText } from "lucide-react";
import type { CommandGroupEntry } from "@groot/shell/components/CommandPalette";
import { useCommandPaletteStore } from "@groot/shell/store/command-palette";
import type { ChatSearchHit } from "../../../shared/api/bots";
import { botsApi } from "../../lib/bots-api";
import { messageJumpPath } from "../../lib/message-jump";
import { messageTime } from "../chat-message/message-chrome";

const MIN_QUERY = 2;
const SETTLE_MS = 200;
const EXCERPT_CHARS = 90;

function useSettledQuery(query: string): string {
  const [settled, setSettled] = useState(query);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(query), SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);
  return settled;
}

function excerpt(text: string, query: string): string {
  const flat = oneLine(text);
  const word = query.toLowerCase().split(/\s+/).find(Boolean) ?? "";
  const at = Math.max(0, flat.toLowerCase().indexOf(word));
  const start = Math.max(0, Math.min(at - 30, flat.length - EXCERPT_CHARS));
  const line = flat.slice(start, start + EXCERPT_CHARS);
  return `${start > 0 ? "…" : ""}${line}${start + EXCERPT_CHARS < flat.length ? "…" : ""}`;
}

function hitItem(
  hit: ChatSearchHit,
  bot: { id: string; name: string },
  query: string,
  navigate: (to: string) => void,
) {
  return {
    id: `chat-message-${hit.id}`,
    label: excerpt(hit.text, query),
    icon: MessageSquareText,
    action: "Jump to message",
    description: `${hit.role === "user" ? "You" : bot.name} · ${messageTime(hit.createdAt).short}`,
    keywords: [hit.text],
    onSelect: () => navigate(messageJumpPath(bot.id, hit.id)),
  };
}

export function useLiveChatCommandGroup(
  bot: { id: string; name: string } | undefined,
  navigate: (to: string) => void,
): CommandGroupEntry[] {
  const open = useCommandPaletteStore((state) => state.open);
  const typed = useCommandPaletteStore((state) => state.query).trim();
  const query = useSettledQuery(typed);
  const enabled = open && bot !== undefined && query.length >= MIN_QUERY;
  const { data } = useQuery({
    queryKey: ["chat-search", bot?.id, query],
    queryFn: () => botsApi.searchChat({ params: { id: bot!.id }, query: { q: query } }),
    enabled,
    staleTime: 10_000,
  });
  return useMemo(() => {
    if (!enabled || !bot || !data?.hits.length) return [];
    return [
      {
        id: "this-chat",
        heading: "This chat",
        items: data.hits.map((hit) => hitItem(hit, bot, query, navigate)),
      },
    ];
  }, [enabled, bot, data, query, navigate]);
}
