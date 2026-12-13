import { ChevronDown, Settings2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@groot/ui/dropdown-menu";
import type { Bot } from "../../shared/api/bots";
import { BotAvatar } from "./BotAvatar";

export type BotMenuView = "main" | null;

interface BotMenuProps {
  bot: Bot;
  view: BotMenuView;
  onViewChange: (view: BotMenuView) => void;
  onEditBot: () => void;
}

export function BotMenu({ bot, view, onViewChange, onEditBot }: BotMenuProps) {
  return (
    <DropdownMenu open={view !== null} onOpenChange={(open) => onViewChange(open ? "main" : null)}>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            className="text-foreground hover:bg-muted data-popup-open:bg-muted focus-visible:ring-ring/50 flex h-8 min-w-0 items-center gap-2 rounded-lg px-2 text-left font-medium outline-none focus-visible:ring-3"
            aria-label={`${bot.name} menu`}
            title={bot.description || undefined}
          />
        }
      >
        <BotAvatar name={bot.name} className="size-5" />
        <span className="truncate">{bot.name}</span>
        <ChevronDown className="text-muted-foreground size-3.5 shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-[min(28rem,70vh)] w-[min(20rem,calc(100vw-2rem))] overflow-y-auto"
      >
        {bot.description && (
          <>
            <p className="text-muted-foreground line-clamp-3 px-2 py-1.5 text-xs">
              {bot.description}
            </p>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem onSelect={onEditBot}>
          <Settings2 />
          Bot settings
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
