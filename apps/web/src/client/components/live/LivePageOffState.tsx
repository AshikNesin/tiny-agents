import { Button } from "@groot/ui/button";
import { EmptyState, ErrorState } from "@groot/ui/empty-state";
import type { PageItem, PageOffCopy } from "./surface";
import { cn } from "@groot/ui/lib/utils";

export const SURFACE_STATE = "absolute inset-0";

export function SurfaceLoading({ text }: { text: string }) {
  return (
    <p
      className={cn(
        SURFACE_STATE,
        "flex items-center justify-center text-sm text-muted-foreground",
      )}
      aria-live="polite"
    >
      <span className="shimmer-text">{text}</span>
    </p>
  );
}

export function OffState({
  off,
  kind,
  item,
  onOpen,
}: {
  off: PageOffCopy;
  kind: string;
  item: PageItem;
  onOpen: () => void;
}) {
  if (item.starting) {
    const installing = item.phase === "installing";
    return (
      <EmptyState
        icon={off.icon}
        title={installing ? off.installing.title : off.starting}
        description={installing ? off.installing.description : "This takes a few seconds."}
        className={SURFACE_STATE}
      />
    );
  }
  if (item.error) {
    return (
      <ErrorState
        title={off.failed}
        description={
          <span className="block break-words" data-testid={`${kind}-page-error`}>
            {item.error}
          </span>
        }
        action={
          <Button size="sm" variant="outline" onClick={onOpen}>
            Try again
          </Button>
        }
        className={SURFACE_STATE}
      />
    );
  }
  return (
    <EmptyState
      icon={off.icon}
      title={off.closed.title}
      description={off.closed.description}
      action={
        <Button size="sm" onClick={onOpen} data-testid={`${kind}-page-open`}>
          {off.closed.open}
        </Button>
      }
      className={SURFACE_STATE}
    />
  );
}
