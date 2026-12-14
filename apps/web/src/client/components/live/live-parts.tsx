import type { ReactNode } from "react";
import { Hand, LoaderCircle, MousePointerClick } from "lucide-react";
import { cn } from "@groot/ui/lib/utils";
import type { Connection } from "../../lib/live-view";
import type { VncState } from "../browser/VncView";

export function TakeoverBanner({
  testId,
  asked,
  reason,
  note,
}: {
  testId: string;
  asked: ReactNode;
  reason: string;
  note: string;
}) {
  return (
    <div
      className="flex shrink-0 items-start gap-2 border-b bg-warning/15 px-3 py-2 text-sm sm:px-4"
      data-testid={testId}
    >
      <Hand className="mt-0.5 size-4 shrink-0 text-warning" />
      <span className="min-w-0">
        <span className="font-medium">{asked}</span> {reason}{" "}
        <span className="text-muted-foreground">{note}</span>
      </span>
    </div>
  );
}

export function ConnectingOverlay({
  vncState,
  connecting,
}: {
  vncState: VncState;
  connecting: string;
}) {
  return (
    <div className="absolute inset-0 flex items-center justify-center gap-2 bg-background/70 text-xs text-muted-foreground">
      <LoaderCircle className="size-3.5 animate-spin" />
      {vncState === "connecting" ? connecting : "Reconnecting…"}
    </div>
  );
}

export function TakeControlLayer({
  testId,
  title,
  onTake,
}: {
  testId: string;
  title: string;
  onTake: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onTake}
      aria-label="Take control"
      title={title}
      className="group absolute inset-0 flex cursor-pointer items-end justify-center pb-4 outline-none hover:bg-foreground/5 focus-visible:bg-foreground/5"
      data-testid={testId}
    >
      <span className="flex h-7 items-center gap-1.5 rounded-lg bg-foreground px-2.5 text-xs font-medium text-background opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 pointer-coarse:opacity-100">
        <MousePointerClick className="size-3.5" aria-hidden />
        Click to take control
      </span>
    </button>
  );
}

export function DrivingFrame({ testId }: { testId: string }) {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 ring-2 ring-success ring-inset"
      data-testid={testId}
    />
  );
}

export function StatusChip({
  connection,
  live,
  yours,
  driver,
  testId,
  driverTestId,
}: {
  connection: Connection;
  live: boolean;
  yours: boolean;
  driver: string;
  testId?: string;
  driverTestId: string;
}) {
  const mine = live && yours;
  return (
    <span
      className={cn(
        "inline-flex min-w-0 shrink items-center gap-1.5 text-xs",
        mine ? "text-foreground" : "text-muted-foreground",
      )}
      aria-live="polite"
      data-testid={testId}
    >
      <span
        className={cn("size-1.5 shrink-0 rounded-full", live ? "bg-success" : connection.dot)}
        aria-hidden
      />
      {live ? (
        <span className={cn("truncate", mine && "@max-md:sr-only")} data-testid={driverTestId}>
          {driver}
        </span>
      ) : (
        <span className="truncate">{connection.label}</span>
      )}
    </span>
  );
}
