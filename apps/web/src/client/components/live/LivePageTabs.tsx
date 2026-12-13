import type { ComponentProps, ReactNode } from "react";
import { Hand, X } from "lucide-react";
import { cn } from "@groot/ui/lib/utils";
import type { LiveViewKind } from "../../lib/live-view";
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

export function LiveTabList({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn("flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto", className)}
    >
      {children}
    </div>
  );
}

export function LiveTabDot({ className, ...props }: ComponentProps<"span">) {
  return (
    <span className={cn("size-1.5 shrink-0 rounded-full", className)} aria-hidden {...props} />
  );
}

export function LiveTab({
  selected,
  onSelect,
  testId,
  dot,
  label,
  meta,
  children,
  close,
}: {
  selected: boolean;
  onSelect: () => void;
  testId: string;
  dot: ReactNode;
  label: string;
  meta?: ReactNode;
  children?: ReactNode;
  close?: { label: string; onClose: () => void; testId: string };
}) {
  return (
    <div
      className={cn(
        "group flex h-7 shrink-0 items-center rounded-md text-sm",
        selected
          ? "bg-muted text-foreground"
          : "text-muted-foreground hover:bg-muted/50 hover:text-foreground",
      )}
    >
      <button
        type="button"
        role="tab"
        aria-selected={selected}
        onClick={onSelect}
        className={cn(
          "flex h-full items-center gap-1.5 rounded-md pl-2.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
          close ? "pr-1" : "pr-2.5",
        )}
        data-testid={testId}
      >
        {dot}
        <span className="font-medium">{label}</span>
        {meta && <span className="text-xs text-muted-foreground">{meta}</span>}
        {children}
      </button>
      {close && (
        <button
          type="button"
          onClick={close.onClose}
          aria-label={close.label}
          className="mr-1 rounded p-0.5 text-muted-foreground opacity-60 outline-none group-hover:opacity-100 hover:bg-muted hover:text-foreground focus-visible:opacity-100 focus-visible:ring-3 focus-visible:ring-ring/50"
          data-testid={close.testId}
        >
          <X className="size-3.5" />
        </button>
      )}
    </div>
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
    <LiveTabList label={page.tabs.label} className="@max-lg:basis-full">
      {items.map((i) => (
        <LiveTab
          key={i.profile}
          selected={i.profile === profile}
          onSelect={() => onSelect(i.profile)}
          testId={`${kind}-tab-${i.profile}`}
          dot={
            <LiveTabDot
              className={
                i.active
                  ? i.driver === "human"
                    ? "bg-primary"
                    : "bg-success"
                  : i.starting
                    ? "animate-pulse bg-warning"
                    : page.tabs.errorDot && i.error
                      ? "bg-destructive"
                      : "bg-muted-foreground/40"
              }
            />
          }
          label={i.label}
          meta={usersOf(i, page.tabs.own)}
        >
          {page.takeover && i.takeover && (
            <Hand className="size-3.5 text-primary" aria-label="Needs you" />
          )}
        </LiveTab>
      ))}
    </LiveTabList>
  );
}
