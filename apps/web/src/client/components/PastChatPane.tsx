import { useCallback, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, MessageSquareReply, MoreHorizontal, Trash2 } from "lucide-react";
import { Button } from "@groot/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@groot/ui/dropdown-menu";
import { useConfirm } from "@groot/ui/primitives";
import { toast } from "sonner";
import type { Bot } from "../../shared/api/bots";
import { botsApi } from "../lib/bots-api";
import { PAST_CHAT } from "../lib/chat-mode";
import { useBotsStore } from "../store/bots";
import { useForgetPastChat } from "../queries/bots";
import { usePastChat } from "../store/use-chat";
import { BotAvatar } from "./BotAvatar";
import { ChatScrollerProvider, ChatSessionTranscript } from "./ChatSessionTranscript";
import { messageCountLabel, pastChatRange, pastChatTitle } from "../lib/past-chats";
import { NavButton } from "./shell/NavButton";
import { errorMessage } from "../lib/errors";
import { cn } from "@groot/ui/lib/utils";

interface PastChatPaneProps {
  bot: Bot;
  chatId: string;
}

export function PastChatPane(props: PastChatPaneProps) {
  return (
    <ChatScrollerProvider mode={PAST_CHAT}>
      <PastChatPaneBody {...props} />
    </ChatScrollerProvider>
  );
}

function PastChatPaneBody({ bot, chatId }: PastChatPaneProps) {
  const navigate = useNavigate();
  const confirm = useConfirm();
  const adoptBot = useBotsStore((s) => s.adoptBot);
  const forgetPastChat = useForgetPastChat();
  const [busy, setBusy] = useState(false);

  const leave = useCallback(
    () => navigate(`/chats/${bot.id}`, { replace: true }),
    [navigate, bot.id],
  );
  const session = usePastChat(bot.id, chatId, leave);
  const chat = session.chat;
  const title = chat ? pastChatTitle(chat) : "";

  const goToCurrent = () => navigate(`/chats/${bot.id}`);

  const continueChat = async () => {
    setBusy(true);
    try {
      adoptBot(await botsApi.continuePastChat({ params: { id: bot.id, chatId } }));
      navigate(`/chats/${bot.id}`, { replace: true });
      toast.success("Chat continued. Find the one you left with ⌘K.");
    } catch (error) {
      toast.error(errorMessage(error, "Failed to continue the chat"));
      setBusy(false);
    }
  };

  const deleteChat = async () => {
    const ok = await confirm({
      title: "Delete this chat?",
      description: `"${title}" is removed from ${bot.name}'s chat history. This can't be undone.`,
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!ok) return;
    try {
      await botsApi.deletePastChat({ params: { id: bot.id, chatId } });
      forgetPastChat(bot.id, chatId);
      navigate(`/chats/${bot.id}`, { replace: true });
      toast.success("Chat deleted");
    } catch (error) {
      toast.error(errorMessage(error, "Failed to delete the chat"));
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="border-border flex h-12 shrink-0 items-center gap-2 border-b px-3 sm:px-4">
        <NavButton />
        <Button
          variant="ghost"
          size="icon-sm"
          className="-ml-1 shrink-0"
          onClick={goToCurrent}
          aria-label="Back to current chat"
          title="Back to current chat"
        >
          <ArrowLeft />
        </Button>
        <h1 className="flex min-w-0 items-center gap-2 text-sm">
          <BotAvatar name={bot.name} className="size-5 shrink-0" />
          <span
            className={cn(
              "truncate",
              chat ? "text-muted-foreground hidden sm:inline" : "font-medium",
            )}
          >
            {bot.name}
          </span>
          {chat && (
            <>
              <span className="text-muted-foreground/70 hidden sm:inline" aria-hidden>
                /
              </span>
              <span className="min-w-0 truncate font-medium">{title}</span>
            </>
          )}
        </h1>
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground hover:text-foreground"
                  aria-label="Past chat actions"
                  title="More"
                  disabled={!chat}
                />
              }
            >
              <MoreHorizontal />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => void continueChat()} disabled={busy}>
                <MessageSquareReply /> Continue this chat
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => void deleteChat()}>
                <Trash2 /> Delete chat
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <ChatSessionTranscript bot={bot} chatId={chatId} chat={session} mode={PAST_CHAT} />

      <footer className="border-border shrink-0 border-t px-4 py-3">
        <div
          className="mx-auto flex w-full max-w-184 flex-col gap-3 sm:flex-row sm:items-center"
          data-testid="past-chat-footer"
        >
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm">Past chat{chat ? ` · ${title}` : ""}</p>
            <p className="text-muted-foreground text-xs">
              {chat
                ? `${pastChatRange(chat)} · ${messageCountLabel(chat.messageCount)}`
                : "Loading…"}
            </p>
          </div>
          <div className="flex shrink-0 gap-1.5">
            <Button size="sm" variant="ghost" onClick={goToCurrent}>
              Current chat
            </Button>
            <Button size="sm" onClick={() => void continueChat()} disabled={!chat || busy}>
              Continue this chat
            </Button>
          </div>
        </div>
      </footer>
    </div>
  );
}
