import { useEffect, useMemo, useState, type ReactNode } from "react";
import { WifiOff } from "lucide-react";
import type { Bot } from "../../shared/api/bots";
import type { ChatMode } from "../lib/chat-mode";
import type { ChatView } from "../lib/chat-session";
import { useHttpOwnerActions } from "../lib/owner-actions";
import { useMessageJump } from "../lib/message-jump";
import { useOnline } from "../lib/online";
import { ToolImageContext, toolImageUrl } from "../lib/tool-images";
import { LiveBrowserSlot } from "./chat-message/LiveBrowserCard";
import { Transcript, type TranscriptPages } from "./Transcript";
import { Message } from "./ui/message";
import { MessageScrollerItem, MessageScrollerProvider } from "./ui/message-scroller";
import { Spinner } from "./ui/spinner";
import { TypingIndicator } from "./ui/transcript-parts";

function useSettled(active: boolean, ms: number): boolean {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!active) {
      setSettled(false);
      return;
    }
    const timer = window.setTimeout(() => setSettled(true), ms);
    return () => window.clearTimeout(timer);
  }, [active, ms]);
  return active && settled;
}

export function ChatScrollerProvider({ mode, children }: { mode: ChatMode; children: ReactNode }) {
  return (
    <MessageScrollerProvider autoScroll={mode.autoScroll} defaultScrollPosition={mode.openAt}>
      {children}
    </MessageScrollerProvider>
  );
}

function useOpeningAnchors(on: boolean, hasMessages: boolean): boolean {
  const [anchoring, setAnchoring] = useState(true);
  useEffect(() => {
    if (!on || !anchoring || !hasMessages) return;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setAnchoring(false));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [on, anchoring, hasMessages]);
  return on && anchoring;
}

export interface ChatSessionTranscriptProps {
  bot: Pick<Bot, "id" | "name">;
  chatId?: string;
  chat: ChatView & { loadOlder(): Promise<void> };
  mode: ChatMode;
}

export function ChatSessionTranscript({ bot, chatId, chat, mode }: ChatSessionTranscriptProps) {
  const imageUrl = useMemo(() => toolImageUrl(bot.id, chatId), [bot.id, chatId]);
  const ownerActions = useHttpOwnerActions(bot.id);
  const { messages } = chat;
  const pages: TranscriptPages = {
    hasMore: chat.hasMore,
    loadingOlder: chat.loadingOlder,
    loadOlder: chat.loadOlder,
  };
  const reconnecting = useSettled(chat.health === "reconnecting", 1000);
  const online = useOnline();
  const settledLoading = useSettled(chat.health === "loading" && messages.length === 0, 300);
  const showLoading =
    mode.loadingSpinner === "immediate" ? chat.health === "loading" : settledLoading;
  const anchoring = useOpeningAnchors(mode.scrollAnchors, messages.length > 0);
  const highlightId = useMessageJump(chat);

  return (
    <ToolImageContext.Provider value={imageUrl}>
      <div className="relative flex min-h-0 flex-1 flex-col">
        {mode.streamHealth && (!online || reconnecting) && (
          <div
            role="status"
            className="bg-popover text-muted-foreground border-border absolute top-2 left-1/2 z-20 flex h-7 -translate-x-1/2 items-center gap-2 rounded-lg border px-2.5 text-xs whitespace-nowrap shadow-sm"
          >
            {online ? (
              <>
                <Spinner className="size-3" aria-hidden />
                Reconnecting…
              </>
            ) : (
              <>
                <WifiOff className="size-3" aria-hidden />
                You're offline. Messages send when you're back.
              </>
            )}
          </div>
        )}
        <LiveBrowserSlot />
        {showLoading && (
          <div className="text-muted-foreground absolute inset-0 flex items-center justify-center">
            <Spinner className="size-4" />
          </div>
        )}
        <div className="flex min-h-0 flex-1 flex-col">
          <Transcript
            botName={bot.name}
            pages={pages}
            timeline={chat.timeline}
            actions={mode.ownerActions ? ownerActions : undefined}
            unreadDividerId={mode.unreadDivider ? chat.unreadDividerId : undefined}
            scrollAnchor={
              mode.scrollAnchors && chat.unreadDividerId !== null
                ? (i) => anchoring && chat.isRead(i)
                : undefined
            }
            tail={
              mode.typing && chat.typing ? (
                <MessageScrollerItem messageId="typing">
                  <Message>
                    <TypingIndicator label={`${bot.name} is typing`} />
                  </Message>
                </MessageScrollerItem>
              ) : undefined
            }
            contentTestId={mode.contentTestId}
            highlightId={highlightId}
          />
        </div>
      </div>
    </ToolImageContext.Provider>
  );
}
