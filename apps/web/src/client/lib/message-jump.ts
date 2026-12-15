import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { useMessageScroller } from "../components/ui/message-scroller";
import type { ChatView } from "./chat-session";
import type { TimelineItem } from "./chat-timeline";

const MESSAGE_PARAM = "message";
const MAX_PAGES = 40;
const HIGHLIGHT_MS = 2_000;

export function messageJumpPath(botId: string, messageId: string): string {
  return `/chats/${encodeURIComponent(botId)}?${MESSAGE_PARAM}=${encodeURIComponent(messageId)}`;
}

function rowOf(timeline: readonly TimelineItem[], messageId: string): string | null {
  for (const item of timeline) {
    if (item.kind !== "message") continue;
    if ((item.ids ?? [item.message.id]).includes(messageId)) return item.message.id;
  }
  return null;
}

export function useMessageJump(chat: ChatView & { loadOlder(): Promise<void> }): string | null {
  const [params, setParams] = useSearchParams();
  const target = params.get(MESSAGE_PARAM);
  const { scrollToMessage } = useMessageScroller();
  const [highlight, setHighlight] = useState<string | null>(null);
  const pages = useRef(0);
  const row = target ? rowOf(chat.timeline, target) : null;
  const { health, hasMore, loadingOlder, loadOlder: showEarlier } = chat;

  useEffect(() => {
    if (!target || health === "loading") return;
    const drop = () => {
      pages.current = 0;
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.delete(MESSAGE_PARAM);
          return next;
        },
        { replace: true },
      );
    };
    if (row === null) {
      if (loadingOlder) return;
      if (hasMore && pages.current < MAX_PAGES) {
        pages.current += 1;
        void showEarlier();
        return;
      }
      toast("That message is no longer in this chat.");
      drop();
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      scrollToMessage(row, { align: "center", behavior: "smooth" });
      setHighlight(row);
      drop();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [target, row, health, hasMore, loadingOlder, showEarlier, scrollToMessage, setParams]);

  useEffect(() => {
    if (!highlight) return;
    const timer = window.setTimeout(() => setHighlight(null), HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [highlight]);

  return highlight;
}
