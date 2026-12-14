import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Globe, History, MonitorPlay, SquarePen } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@groot/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@groot/ui/dropdown-menu";
import { cn } from "@groot/ui/lib/utils";
import type { Bot } from "../../../shared/api/bots";
import { botsApi } from "../../lib/bots-api";
import { errorMessage } from "../../lib/errors";
import { pastChatRange, pastChatTitle } from "../../lib/past-chats";
import { useResource } from "../../queries/resource";
import { useBotsStore } from "../../store/bots";
import { BotAvatar } from "../BotAvatar";
import { BotMenu } from "../BotMenu";
import { NavButton } from "../shell/NavButton";
import type { LiveViews } from "./live-views";

const ACTION = "text-muted-foreground hover:text-foreground";

function PastChatsMenu({ botId }: { botId: string }) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const chats = useResource(
    ["bots", "past-chats", botId],
    async () => (await botsApi.pastChats({ params: { id: botId } })).chats,
    "Could not load past chats",
    { enabled: open },
  );
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className={ACTION}
            aria-label="Past chats"
            title="Past chats"
          />
        }
      >
        <History />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="max-h-[min(24rem,70vh)] w-[min(20rem,calc(100vw-2rem))] overflow-y-auto"
      >
        {chats.status === "loading" ? (
          <p className="text-muted-foreground px-2 py-1.5 text-xs">Loading…</p>
        ) : chats.status === "failed" ? (
          <p className="text-destructive px-2 py-1.5 text-xs">{chats.loadError}</p>
        ) : chats.data.length === 0 ? (
          <p className="text-muted-foreground px-2 py-1.5 text-xs">
            No past chats yet. A chat lands here when you start a new one.
          </p>
        ) : (
          chats.data.map((chat) => (
            <DropdownMenuItem
              key={chat.id}
              onSelect={() => navigate(`/chats/${botId}/history/${chat.id}`)}
            >
              <span className="min-w-0 flex-1 truncate">{pastChatTitle(chat)}</span>
              <span className="text-muted-foreground shrink-0 text-xs">{pastChatRange(chat)}</span>
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function NewChatButton({ botId, disabled }: { botId: string; disabled: boolean }) {
  const adoptBot = useBotsStore((s) => s.adoptBot);
  const [starting, setStarting] = useState(false);
  const start = async () => {
    setStarting(true);
    try {
      adoptBot(await botsApi.reset({ params: { id: botId } }));
    } catch (error) {
      toast.error(errorMessage(error, "Could not start a new chat"));
    } finally {
      setStarting(false);
    }
  };
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className={ACTION}
      onClick={() => void start()}
      disabled={disabled || starting}
      aria-label="New chat"
      title="New chat. This one moves to past chats."
    >
      <SquarePen />
    </Button>
  );
}

export function ChatPaneHeader({
  bot,
  guest,
  onEditBot,
  live,
  canStartNew,
  actions,
}: {
  bot: Bot;
  guest: boolean;
  onEditBot: () => void;
  live: Pick<
    LiveViews,
    "hasComputer" | "liveAvailable" | "liveShown" | "liveBusy" | "liveLabel" | "toggleLive"
  >;
  canStartNew: boolean;
  actions?: ReactNode;
}) {
  const { hasComputer, liveAvailable, liveShown, liveBusy, liveLabel, toggleLive } = live;
  return (
    <header className="border-border flex h-12 shrink-0 items-center gap-2 border-b px-3 sm:px-4">
      <NavButton />
      <h1 className="flex min-w-0 items-center text-sm font-medium">
        {guest ? (
          <span className="flex min-w-0 items-center gap-2" title={bot.description || undefined}>
            <BotAvatar name={bot.name} className="size-5" />
            <span className="truncate">{bot.name}</span>
          </span>
        ) : (
          <BotMenu bot={bot} onEditBot={onEditBot} />
        )}
      </h1>
      {(bot.guestIds?.length ?? 0) > 0 && (
        <span
          className="text-muted-foreground shrink-0 text-xs"
          title="Shared chat: everyone in it sees every message"
        >
          Shared
        </span>
      )}
      <div className="ml-auto flex shrink-0 items-center gap-0.5">
        {!guest && <PastChatsMenu botId={bot.id} />}
        {!guest && <NewChatButton botId={bot.id} disabled={!canStartNew} />}
        {liveAvailable && (
          <Button
            variant="ghost"
            size="icon-sm"
            className={cn(ACTION, "relative", liveShown && "bg-muted text-foreground")}
            onClick={toggleLive}
            aria-label={liveLabel}
            aria-pressed={liveShown}
            title={liveBusy ? liveLabel.replace("Open live view, ", "") : "Live view"}
            data-testid="live-view-toggle"
          >
            {hasComputer ? <MonitorPlay /> : <Globe />}
            {liveBusy && (
              <span
                className="bg-info absolute top-1 right-1 size-1.5 rounded-full"
                aria-hidden
                data-testid="live-view-activity"
              />
            )}
          </Button>
        )}
        {actions}
      </div>
    </header>
  );
}
