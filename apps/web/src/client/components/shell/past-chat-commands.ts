import { History } from "lucide-react";
import type { CommandGroupEntry } from "@groot/shell/components/CommandPalette";
import type { PastChat } from "../../../shared/api/bots";
import { pastChatRange, pastChatTitle } from "../../lib/past-chats";

export function pastChatGroup(
  bots: readonly { id: string; name: string }[],
  chats: Record<string, readonly PastChat[]>,
  navigate: (to: string) => void,
): CommandGroupEntry[] {
  const items = bots.flatMap((bot) =>
    (chats[bot.id] ?? []).map((chat) => ({
      id: `past-chat-${chat.id}`,
      label: pastChatTitle(chat),
      icon: History,
      description: `${bot.name} · ${pastChatRange(chat)}`,
      keywords: chat.lastMessagePreview ? [chat.lastMessagePreview] : [],
      onSelect: () => navigate(`/chats/${bot.id}/history/${chat.id}`),
    })),
  );
  return items.length === 0 ? [] : [{ heading: "Past chats", items }];
}
