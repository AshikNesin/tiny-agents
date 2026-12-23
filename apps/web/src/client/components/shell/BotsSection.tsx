import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Brain,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Star,
  StarOff,
  Trash2,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@groot/ui/dropdown-menu";
import { cn } from "@groot/ui/lib/utils";
import type { BotListEntry } from "../../../shared/api/bots";
import {
  groupBots,
  previewLine,
  RECENT_FOLD_LIMIT,
  relativeTime,
  visibleRecent,
} from "../../lib/bot-groups";
import { attentionOf, stateLabel, waitingLabel } from "../../lib/attention";
import { useBotsStore } from "../../store/bots";
import { useViewer, viewerRole } from "../../queries/viewer";
import { useWorkingBotIds } from "../../../core-plugins/tasks/web/public";
import { useUiStore } from "../../store/ui";
import { useDeleteBot } from "../../lib/use-delete-bot";
import { NEW_BOT_KEYS, useShortcutText } from "../keys";
import { BotAvatar } from "../BotAvatar";
import { DefaultBotMark } from "../DefaultBotMark";
import { MoreRow, SidebarSection } from "./SidebarSection";
import { SIDEBAR_ICON_BUTTON, SIDEBAR_ROW } from "./SidebarFrame";

function RowStatus({
  bot,
  active,
  working,
}: {
  bot: BotListEntry;
  active: boolean;
  working: boolean;
}) {
  const { waiting, replying, unread } = attentionOf(bot);
  if (waiting > 0) {
    return (
      <span
        role="img"
        aria-label={waitingLabel(bot)}
        className="bg-warning/15 text-warning flex h-4.5 min-w-4.5 items-center justify-center rounded-full px-1 text-2xs font-medium tabular-nums"
      >
        {waiting}
      </span>
    );
  }
  if (replying || working) {
    return (
      <span
        role="status"
        aria-label={replying ? "Replying" : "Working on a task"}
        className="bg-info block size-1.5 shrink-0 animate-pulse rounded-full"
      />
    );
  }
  if (unread && !active) {
    return (
      <span
        role="img"
        aria-label="Unread"
        className="bg-foreground block size-1.5 shrink-0 rounded-full"
      />
    );
  }
  return null;
}

function BotRow({
  bot,
  active,
  working,
  onNavigate,
}: {
  bot: BotListEntry;
  active: boolean;
  working: boolean;
  onNavigate: () => void;
}) {
  const togglePin = useBotsStore((s) => s.togglePin);
  const setDefault = useBotsStore((s) => s.setDefault);
  const openEditBot = useUiStore((s) => s.openEditBot);
  const deleteBot = useDeleteBot();
  const navigate = useNavigate();
  const owner = viewerRole(useViewer()) === "owner";
  const pinned = bot.pinnedAt !== null;
  const preview = bot.lastMessagePreview ? previewLine(bot.lastMessagePreview) : "";
  const previewId = `bot-preview-${bot.id}`;

  return (
    <li className="group/row relative">
      <Link
        to={`/chats/${bot.id}`}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        aria-label={
          working && stateLabel(bot) === bot.name ? `${bot.name}, working` : stateLabel(bot)
        }
        aria-describedby={preview ? previewId : undefined}
        title={preview || undefined}
        className={SIDEBAR_ROW}
      >
        <BotAvatar name={bot.name} className="size-4.5 text-3xs" />
        <span className="flex min-w-0 flex-1 items-center gap-1">
          <span className="truncate">{bot.name}</span>
          {bot.isDefault && <DefaultBotMark />}
          {pinned && (
            <Pin
              aria-label="Pinned"
              className="text-muted-foreground/60 size-3 shrink-0 rotate-45"
            />
          )}
        </span>
        {preview && (
          <span id={previewId} className="sr-only">
            {preview}
          </span>
        )}
        {preview && (
          <span className="text-muted-foreground/80 shrink-0 text-2xs tabular-nums group-focus-within/row:invisible group-hover/row:invisible group-has-[[data-popup-open]]/row:invisible">
            {relativeTime(bot.lastActivityAt)}
          </span>
        )}
        <span className="group-focus-within/row:hidden group-hover/row:hidden group-has-[[data-popup-open]]/row:hidden">
          <RowStatus bot={bot} active={active} working={working} />
        </span>
      </Link>
      {owner && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <button
                type="button"
                aria-label={`${bot.name} actions`}
                className="text-muted-foreground hover:text-sidebar-foreground focus-visible:ring-sidebar-ring absolute top-1 right-1 flex size-6 items-center justify-center rounded-md opacity-0 outline-none group-focus-within/row:opacity-100 group-hover/row:opacity-100 focus-visible:ring-1 data-popup-open:opacity-100"
              />
            }
          >
            <MoreHorizontal className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" side="right">
            <DropdownMenuItem onSelect={() => void togglePin(bot.id)}>
              {pinned ? <PinOff className="size-4" /> : <Pin className="size-4" />}
              {pinned ? "Unpin" : "Pin"}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void setDefault(bot.id, !bot.isDefault)}>
              {bot.isDefault ? <StarOff className="size-4" /> : <Star className="size-4" />}
              {bot.isDefault ? "Remove as default" : "Make default"}
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void openEditBot(bot.id)}>
              <Pencil className="size-4" /> Edit bot
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => navigate(`/memory?bot=${encodeURIComponent(bot.id)}`)}
            >
              <Brain className="size-4" /> Memory
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => deleteBot(bot)}>
              <Trash2 className="size-4" /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  );
}

interface BotsSectionProps {
  bots: BotListEntry[];
  activeId: string | null;
  onNavigate?: () => void;
}

export function BotsSection({ bots, activeId, onNavigate = () => {} }: BotsSectionProps) {
  const openCreateBot = useUiStore((s) => s.openCreateBot);
  const newBotKeys = useShortcutText(NEW_BOT_KEYS);
  const role = viewerRole(useViewer());
  const loading = useBotsStore((s) => s.loading);
  const working = useWorkingBotIds(role === "owner");
  const [expanded, setExpanded] = useState(false);
  const { pinned, recent } = useMemo(() => groupBots(bots), [bots]);
  const above = pinned.length;
  const shown = visibleRecent(recent, expanded, activeId);
  const hidden = recent.length - shown.length;
  const foldable = recent.length > shown.length || (expanded && recent.length > RECENT_FOLD_LIMIT);

  return (
    <SidebarSection
      title="Bots"
      action={
        role === "owner" && (
          <button
            type="button"
            onClick={openCreateBot}
            aria-label="New bot"
            title={`New bot (${newBotKeys})`}
            className={cn(SIDEBAR_ICON_BUTTON, "size-6")}
          >
            <Plus className="size-3.5" />
          </button>
        )
      }
    >
      {bots.length === 0 && !loading && (
        <p className="text-muted-foreground text-ui px-2 py-1.5">
          {role === "guest" ? "Nothing shared with you yet." : "No bots yet."}
        </p>
      )}

      {pinned.length > 0 && (
        <>
          <ul className="space-y-px">
            {pinned.map((bot) => (
              <BotRow
                key={bot.id}
                bot={bot}
                active={bot.id === activeId}
                working={working.has(bot.id)}
                onNavigate={onNavigate}
              />
            ))}
          </ul>
        </>
      )}

      {recent.length > 0 && (
        <>
          <ul className={cn("space-y-px", above > 0 && "mt-px")}>
            {shown.map((bot) => (
              <BotRow
                key={bot.id}
                bot={bot}
                active={bot.id === activeId}
                working={working.has(bot.id)}
                onNavigate={onNavigate}
              />
            ))}
          </ul>
          {foldable && (
            <MoreRow hidden={hidden} expanded={expanded} onToggle={() => setExpanded((v) => !v)} />
          )}
        </>
      )}
    </SidebarSection>
  );
}
