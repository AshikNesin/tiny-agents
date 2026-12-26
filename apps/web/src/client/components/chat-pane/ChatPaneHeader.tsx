import { Suspense, type ReactNode } from "react";
import { Globe, MonitorPlay, RotateCcw } from "lucide-react";
import { Button } from "@groot/ui/button";
import { cn } from "@groot/ui/lib/utils";
import type { Bot } from "../../../shared/api/bots";
import { BotAvatar } from "../BotAvatar";
import { BotMenu } from "../BotMenu";
import { PageHeader } from "@groot/shell/components/layout/PageHeader";
import { useSlot } from "../../lib/use-owner-web-plugins";
import { ChatHeaderActions, slotCardKey } from "../../lib/web-slots";
import type { LiveViews } from "./live-views";

const ACTION = "text-muted-foreground hover:text-foreground";

export function ChatPaneHeader({
  bot,
  guest,
  onEditBot,
  live,
  canReset,
  resetting = false,
  onResetContext,
  actions,
}: {
  bot: Bot;
  guest: boolean;
  onEditBot: () => void;
  live: Pick<
    LiveViews,
    "hasComputer" | "liveAvailable" | "liveShown" | "liveBusy" | "liveLabel" | "toggleLive"
  >;
  canReset: boolean;
  resetting?: boolean;
  onResetContext?: () => void;
  actions?: ReactNode;
}) {
  const { hasComputer, liveAvailable, liveShown, liveBusy, liveLabel, toggleLive } = live;
  const pluginActions = useSlot(ChatHeaderActions);
  return (
    <PageHeader
      title={
        guest ? (
          <span className="flex min-w-0 items-center gap-2" title={bot.description || undefined}>
            <BotAvatar name={bot.name} className="size-5" />
            <span className="truncate">{bot.name}</span>
          </span>
        ) : (
          <BotMenu bot={bot} onEditBot={onEditBot} />
        )
      }
      actions={
        <>
          {!guest && onResetContext && (
            <Button
              variant="ghost"
              size="icon-sm"
              className={ACTION}
              onClick={onResetContext}
              disabled={!canReset || resetting}
              aria-label="Reset context"
              title="Reset context (/clear)"
            >
              <RotateCcw />
            </Button>
          )}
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
          {pluginActions.map(({ card: Action }) => (
            <Suspense key={slotCardKey(Action)} fallback={null}>
              <Action bot={bot} guest={guest} />
            </Suspense>
          ))}
          {actions}
        </>
      }
    >
      {(bot.guestIds?.length ?? 0) > 0 && (
        <span
          className="text-muted-foreground shrink-0 text-xs"
          title="Shared chat: everyone in it sees every message"
        >
          Shared
        </span>
      )}
    </PageHeader>
  );
}
