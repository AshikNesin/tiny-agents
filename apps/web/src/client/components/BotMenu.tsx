import { Brain, ChevronDown, Settings2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@groot/ui/dropdown-menu";
import type { Bot } from "../../shared/api/bots";
import { BotAvatar } from "./BotAvatar";

interface BotMenuProps {
  bot: Bot;
  onEditBot: () => void;
}

export function BotMenu({ bot, onEditBot }: BotMenuProps) {
  const navigate = useNavigate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <button
            type="button"
            className="text-foreground hover:bg-muted data-popup-open:bg-muted focus-visible:ring-ring/50 -ml-1.5 flex h-7 min-w-0 items-center gap-2 rounded-lg px-1.5 text-left font-medium outline-none focus-visible:ring-3"
            aria-label={`${bot.name} menu`}
            title={bot.description || undefined}
          />
        }
      >
        <BotAvatar name={bot.name} className="size-5" />
        <span className="truncate">{bot.name}</span>
        <ChevronDown className="text-muted-foreground/70 size-3.5 shrink-0" />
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
        <DropdownMenuItem onSelect={() => navigate(`/memory?bot=${encodeURIComponent(bot.id)}`)}>
          <Brain />
          Memory
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
