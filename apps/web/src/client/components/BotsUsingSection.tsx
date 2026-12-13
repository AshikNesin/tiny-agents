import { Bot } from "lucide-react";
import { Card } from "@groot/ui/card";
import { Checkbox } from "@groot/ui/checkbox";
import { EmptyState } from "@groot/ui/empty-state";
import { listRowClass } from "@groot/ui/list-row";
import { SkeletonList } from "@groot/ui/loading-skeleton";
import { Section } from "@groot/shell/components/layout/Section";
import type { BotListEntry } from "../../shared/api/bots";
import { BotAvatar } from "./BotAvatar";
import { EveryBotSwitch } from "./EveryBotSwitch";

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
      <div className="mb-3">
        <EveryBotSwitch checked={allBots} onCheckedChange={onSetAllBots} />
      </div>
      {bots === null ? (
        <SkeletonList rows={3} leading="circle" trailing={false} />
      ) : bots.length === 0 ? (
        <EmptyState icon={Bot} title="No bots yet" description={emptyDescription} />
      ) : (
        <Card className="divide-y overflow-hidden p-0">
          <ul role="list">
            {bots.map((bot) => {
              const id = `${idPrefix}-${bot.id}`;
              return (
                <li key={bot.id} className={listRowClass}>
                  <Checkbox
                    id={id}
                    checked={botIds.includes(bot.id)}
                    onCheckedChange={(checked) => onToggleBot(bot.id, checked === true)}
                    aria-label={checkboxLabel(bot)}
                  />
                  <label
                    htmlFor={id}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-3"
                  >
                    <BotAvatar name={bot.name} className="size-8 text-xs" />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-foreground">
                        {bot.name}
                      </span>
                      {bot.description && (
                        <span className="block truncate text-xs text-muted-foreground">
                          {bot.description}
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </Section>
  );
}
