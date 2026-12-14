import type { ComponentProps } from "react";
import { Hand } from "lucide-react";
import { cn } from "@groot/ui/lib/utils";
import type { LiveViewKind } from "../../lib/live-view";
import { PaneTabs } from "../PaneTabs";
import type { LivePageSurface, PageItem } from "./surface";

function usersOf(item: PageItem, own: string): string {
  if (item.profile !== "shared") return own;
  const count = item.bots.length;
  return count === 0 ? "no bots yet" : count === 1 ? item.bots[0]!.name : `${count} bots`;
}

export function driverOf(item: PageItem): string {
  if (item.driver === "human") return "You're driving";
  if (item.profile !== "shared") return `${item.label} is driving`;
  return item.bots.length === 1 ? `${item.bots[0]!.name} is driving` : "Bots are driving";
}

export const TAB_STRIP = "flex h-10 shrink-0 items-center gap-1 px-2 sm:px-3";

export function TabDot({ className, ...props }: ComponentProps<"span">) {
  return (
    <span className={cn("size-1.5 shrink-0 rounded-full", className)} aria-hidden {...props} />
  );
}

export function LivePageTabs<L, I extends PageItem>({
  kind,
  page,
  items,
  profile,
  onSelect,
}: {
  kind: LiveViewKind;
  page: LivePageSurface<L, I>;
  items: I[];
  profile: string | undefined;
  onSelect: (profile: string) => void;
}) {
  return (
    <div className={TAB_STRIP}>
      <PaneTabs
        label={page.tabs.label}
        value={profile ?? ""}
        onChange={onSelect}
        tabs={items.map((i) => ({
          key: i.profile,
          testId: `${kind}-tab-${i.profile}`,
          lead: (
            <TabDot
              className={
                i.active
                  ? "bg-success"
                  : i.starting
                    ? "animate-pulse bg-info"
                    : page.tabs.errorDot && i.error
                      ? "bg-destructive"
                      : "bg-muted-foreground/40"
              }
            />
          ),
          label: (
            <>
              {i.label}{" "}
              <span className="text-xs font-normal text-muted-foreground">
                {usersOf(i, page.tabs.own)}
              </span>
            </>
          ),
          trail:
            page.takeover && i.takeover ? (
              <Hand className="size-3.5 text-warning" aria-label="Needs you" />
            ) : undefined,
        }))}
      />
    </div>
  );
}
