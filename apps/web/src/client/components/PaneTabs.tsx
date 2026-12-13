import type { ReactNode } from "react";
import { cn } from "@groot/ui/lib/utils";

export interface PaneTab<K extends string> {
  key: K;
  label: ReactNode;
  lead?: ReactNode;
  trail?: ReactNode;
  testId?: string;
  name?: string;
}

export function PaneTabs<K extends string>({
  label,
  tabs,
  value,
  onChange,
  className,
}: {
  label: string;
  tabs: readonly PaneTab<K>[];
  value: K;
  onChange: (key: K) => void;
  className?: string;
}) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={cn("flex min-w-0 flex-1 items-center gap-1 overflow-x-auto", className)}
    >
      {tabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          role="tab"
          aria-selected={value === tab.key}
          onClick={() => onChange(tab.key)}
          data-testid={tab.testId}
          aria-label={tab.name}
          title={tab.name}
          className={cn(
            "flex h-7 max-w-64 shrink-0 items-center gap-1.5 rounded-lg px-2 text-sm whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
            value === tab.key
              ? "bg-muted text-foreground font-medium"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {tab.lead}
          <span className="truncate">{tab.label}</span>
          {tab.trail && <> {tab.trail}</>}
        </button>
      ))}
    </div>
  );
}

export function PaneBar({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn("border-border flex h-11 shrink-0 items-center gap-1 border-b px-2", className)}
    >
      {children}
    </div>
  );
}
