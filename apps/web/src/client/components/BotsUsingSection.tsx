import { Bot } from "lucide-react";
import { Checkbox } from "@groot/ui/checkbox";
import { EmptyState } from "@groot/ui/empty-state";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { cn } from "@groot/ui/lib/utils";
import { Section } from "@groot/shell/components/layout/Section";
import type { BotListEntry } from "../../shared/api/bots";
import { EveryBotSwitch } from "./EveryBotSwitch";
import { rowClass, rowsClass } from "./library";

export function BotsUsingSection({
  idPrefix,
  bots,
  botIds,
  allBots,
  onToggleBot,
  onSetAllBots,
  checkboxLabel,
  emptyDescription,
}: {
  idPrefix: string;
  bots: BotListEntry[] | null;
  botIds: string[];
  allBots: boolean;
  onToggleBot: (botId: string, enable: boolean) => void;
  onSetAllBots: (allBots: boolean) => void;
  checkboxLabel: (bot: BotListEntry) => string;
  emptyDescription: string;
}) {
  return (
    <Section title="Used by bots" meta={botIds.length === 1 ? "1 bot" : `${botIds.length} bots`}>
      <EveryBotSwitch checked={allBots} onCheckedChange={onSetAllBots} />
      {bots === null ? (
        <SkeletonList rows={3} trailing={false} />
      ) : bots.length === 0 ? (
        <EmptyState size="row" icon={Bot} title="No bots yet" description={emptyDescription} />
      ) : (
        <ul role="list" className={rowsClass}>
          {bots.map((bot) => {
            const id = `${idPrefix}-${bot.id}`;
            return (
              <li key={bot.id}>
                <label htmlFor={id} className={cn(rowClass, "cursor-pointer")}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-foreground">{bot.name}</span>
                    {bot.description && (
                      <span className="block truncate text-xs text-muted-foreground">
                        {bot.description}
                      </span>
                    )}
                  </span>
                  <Checkbox
                    id={id}
                    checked={botIds.includes(bot.id)}
                    onCheckedChange={(checked) => onToggleBot(bot.id, checked === true)}
                    aria-label={checkboxLabel(bot)}
                  />
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
