import { useLayoutEffect, useRef, type ReactNode } from "react";
import { cn } from "@groot/ui/lib/utils";
import { BotAvatar } from "./BotAvatar";

export interface MentionableBot {
  id: string;
  name: string;
  description: string;
}

interface MentionAutocompleteProps {
  items: MentionableBot[];
  active: number;
  onPick: (index: number) => void;
  onHover: (index: number) => void;
  label?: string;
  icon?: (item: MentionableBot) => ReactNode;
}

export function MentionAutocomplete({
  items,
  active,
  onPick,
  onHover,
  label = "Mention a bot",
  icon = (bot) => <BotAvatar name={bot.name} className="size-8" />,
}: MentionAutocompleteProps) {
  const listRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>("[data-selected=true]")
      ?.scrollIntoView({ block: "nearest" });
  }, [active]);

  if (items.length === 0) return null;

  return (
    <div
      role="listbox"
      aria-label={label}
      className="bg-popover text-popover-foreground absolute bottom-full left-0 z-50 mb-2 w-full overflow-hidden rounded-xl border shadow-lg"
    >
      <div ref={listRef} className="max-h-60 overflow-y-auto p-1">
        {items.map((bot, i) => {
          const selected = i === active;
          return (
            <button
              key={bot.id}
              type="button"
              role="option"
              aria-selected={selected}
              data-selected={selected}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onPick(i)}
              onMouseEnter={() => onHover(i)}
              className={cn(
                "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left",
                selected ? "bg-muted" : "hover:bg-muted/50",
              )}
            >
              {icon(bot)}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{bot.name}</span>
                {bot.description && (
                  <span className="text-muted-foreground block truncate text-xs">
                    {bot.description}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
