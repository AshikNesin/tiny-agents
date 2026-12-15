import { Star } from "lucide-react";
import { cn } from "@groot/ui/lib/utils";

export const DEFAULT_BOT_HINT = "Default bot: takes work no other bot covers";

export function DefaultBotMark({ className }: { className?: string }) {
  return (
    <span role="img" aria-label="Default bot" title={DEFAULT_BOT_HINT} className="inline-flex">
      <Star
        aria-hidden
        className={cn("text-muted-foreground size-3 shrink-0 fill-current", className)}
      />
    </span>
  );
}

export function defaultFirst<T extends { isDefault: boolean }>(bots: readonly T[]): T[] {
  return bots.toSorted((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0));
}
