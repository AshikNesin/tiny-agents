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
  below?: boolean;
}

export function MentionAutocomplete({
  items,
  active,
  onPick,
  onHover,
  label = "Mention a bot",
  icon = (bot) => <BotAvatar name={bot.name} className="size-5" />,
  below = false,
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
      className={cn(
        "bg-popover text-popover-foreground border-border absolute left-0 z-50 w-full overflow-hidden rounded-xl border shadow-lg",
        below ? "top-full mt-2" : "bottom-full mb-2",
      )}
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
                "flex min-h-8 w-full items-center gap-2.5 rounded-md px-2 py-1 text-left [&_svg]:shrink-0",
                selected ? "bg-muted" : "hover:bg-muted/60",
              )}
            >
              {icon(bot)}
              <span className="shrink-0 truncate text-[13px]">{bot.name}</span>
              {bot.description && (
                <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs">
                  {bot.description}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
